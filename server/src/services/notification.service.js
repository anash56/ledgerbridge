const { HttpError } = require('../utils/http-error');

const STATUS_RANK = Object.freeze({ PENDING: 0, SIMULATED: 1, SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 });

function createNotificationService({ prisma, provider, clock = () => new Date(), logger = console }) {
  async function dispatch(notification) {
    try {
      const result = await provider.send({ notification });
      return await prisma.notification.update({
        where: { id: notification.id },
        data: {
          provider: provider.name,
          status: result.status,
          providerMessageId: result.providerMessageId,
          attemptCount: { increment: 1 },
          ...(result.status === 'SENT' ? { sentAt: clock() } : {}),
          errorMessage: null,
        },
      });
    } catch (error) {
      logger.error?.('WhatsApp notification dispatch failed', { notificationId: notification.id, error: error.message });
      return prisma.notification.update({
        where: { id: notification.id },
        data: { provider: provider.name, status: 'FAILED', attemptCount: { increment: 1 }, errorMessage: String(error.message || 'Notification delivery failed.').slice(0, 1000) },
      });
    }
  }

  async function createAndDispatch({ organizationId, eventType, message, templateName, templateParameters = [], recipient }) {
    const destination = recipient || await prisma.organization.findUnique({ where: { id: organizationId }, select: { whatsappPhoneNumber: true } }).then((row) => row?.whatsappPhoneNumber || null);
    const notification = await prisma.notification.create({
      data: {
        organizationId,
        eventType,
        recipient: destination || 'UNCONFIGURED',
        message,
        provider: provider.name,
        status: 'PENDING',
        payload: { templateName, templateParameters: templateParameters.map(String), language: process.env.META_WHATSAPP_TEMPLATE_LANGUAGE || 'en_US' },
        ...(destination ? {} : { errorMessage: 'WhatsApp recipient is not configured for this organization.' }),
      },
    });
    if (!destination) {
      return prisma.notification.update({ where: { id: notification.id }, data: { status: 'FAILED' } });
    }
    return dispatch(notification);
  }

  async function notifyOrderCreated({ organizationId, orderNumber, totalAmount, currency = 'INR' }) {
    const message = `LedgerBridge: Order ${orderNumber} has been placed. Total: ${currency} ${totalAmount}. Status: Pending.`;
    return createAndDispatch({ organizationId, eventType: 'ORDER_PLACED', message, templateName: process.env.META_ORDER_TEMPLATE_NAME || 'ledgerbridge_order_update', templateParameters: ['Order placed', orderNumber, `${currency} ${totalAmount}`, 'Pending'] });
  }

  async function notifyOrderApproved({ organizationId, orderNumber, totalAmount, currency = 'INR' }) {
    const message = `LedgerBridge: Order ${orderNumber} has been approved. Total: ${currency} ${totalAmount}.`;
    return createAndDispatch({ organizationId, eventType: 'ORDER_APPROVED', message, templateName: process.env.META_ORDER_TEMPLATE_NAME || 'ledgerbridge_order_update', templateParameters: ['Order approved', orderNumber, `${currency} ${totalAmount}`, 'Approved'] });
  }

  async function notifyPaymentRecorded({ organizationId, invoiceNumber, amount, currency = 'INR', mode, reference }) {
    const message = `LedgerBridge: Payment of ${currency} ${amount} recorded for invoice ${invoiceNumber} via ${mode}${reference ? ` (Ref: ${reference})` : ''}.`;
    return createAndDispatch({ organizationId, eventType: 'PAYMENT_RECORDED', message, templateName: process.env.META_PAYMENT_TEMPLATE_NAME || 'ledgerbridge_payment_recorded', templateParameters: [invoiceNumber, `${currency} ${amount}`, mode, reference || 'Not provided'] });
  }

  async function list(actor, filters) {
    const where = {};
    if (actor.role === 'PLATFORM_ADMIN') {
      if (filters.organizationId) where.organizationId = filters.organizationId;
    } else {
      if (!actor.organizationId || actor.role !== 'CUSTOMER_ADMIN') throw new HttpError(403, 'You cannot view notifications.', 'FORBIDDEN');
      where.organizationId = actor.organizationId;
    }
    if (filters.status) where.status = filters.status;
    if (filters.eventType) where.eventType = filters.eventType;
    if (filters.from || filters.to) {
      where.createdAt = {};
      if (filters.from) where.createdAt.gte = filters.from;
      if (filters.to) { const end = new Date(filters.to); end.setUTCHours(23, 59, 59, 999); where.createdAt.lte = end; }
    }
    const [notifications, total] = await prisma.$transaction([
      prisma.notification.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (filters.page - 1) * filters.limit, take: filters.limit, select: { id: true, organizationId: true, eventType: true, recipient: true, message: true, provider: true, status: true, providerMessageId: true, errorMessage: true, attemptCount: true, sentAt: true, deliveredAt: true, readAt: true, createdAt: true, updatedAt: true, organization: { select: { name: true, slug: true } } } }),
      prisma.notification.count({ where }),
    ]);
    return { notifications, pagination: { page: filters.page, limit: filters.limit, total, pages: Math.ceil(total / filters.limit) } };
  }

  async function get(actor, id) {
    const where = { id };
    if (actor.role !== 'PLATFORM_ADMIN') {
      if (!actor.organizationId || actor.role !== 'CUSTOMER_ADMIN') throw new HttpError(403, 'You cannot view notifications.', 'FORBIDDEN');
      where.organizationId = actor.organizationId;
    }
    const notification = await prisma.notification.findFirst({ where });
    if (!notification) throw new HttpError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
    return notification;
  }

  async function setRecipient(actor, phoneNumber) {
    if (actor.role !== 'CUSTOMER_ADMIN' || !actor.organizationId) throw new HttpError(403, 'Only the Customer Admin can configure the WhatsApp recipient.', 'FORBIDDEN');
    return prisma.$transaction(async (tx) => {
      const organization = await tx.organization.update({ where: { id: actor.organizationId }, data: { whatsappPhoneNumber: phoneNumber }, select: { id: true, name: true, whatsappPhoneNumber: true } });
      await tx.auditLog.create({ data: { organizationId: actor.organizationId, actorId: actor.id, action: 'WHATSAPP_RECIPIENT_UPDATED', entityType: 'ORGANIZATION', entityId: actor.organizationId, metadata: { phoneNumber } } });
      return organization;
    });
  }

  async function retry(actor, id) {
    if (!actor || !['PLATFORM_ADMIN', 'CUSTOMER_ADMIN'].includes(actor.role)) throw new HttpError(403, 'Only administrators can retry notifications.', 'FORBIDDEN');
    const notification = await get(actor, id);
    if (actor.role !== 'PLATFORM_ADMIN' && notification.organizationId !== actor.organizationId) throw new HttpError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
    if (notification.status !== 'FAILED') throw new HttpError(409, 'Only failed notifications can be retried.', 'NOTIFICATION_NOT_RETRYABLE');
    if (notification.provider !== provider.name) throw new HttpError(409, 'The active notification provider differs from the original provider.', 'NOTIFICATION_PROVIDER_MISMATCH');
    let recipient = notification.recipient;
    if (recipient === 'UNCONFIGURED') {
      const organization = await prisma.organization.findUnique({ where: { id: notification.organizationId }, select: { whatsappPhoneNumber: true } });
      recipient = organization?.whatsappPhoneNumber;
      if (!recipient) throw new HttpError(409, 'Configure an organization WhatsApp recipient before retrying.', 'WHATSAPP_RECIPIENT_REQUIRED');
    }
    const pending = await prisma.notification.update({ where: { id }, data: { recipient, status: 'PENDING', providerMessageId: null, sentAt: null, deliveredAt: null, readAt: null, errorMessage: null } });
    return dispatch(pending);
  }

  async function simulatorTest(actor, message) {
    if (actor.role !== 'CUSTOMER_ADMIN' || !actor.organizationId) throw new HttpError(403, 'Only the Customer Admin can run a simulator test.', 'FORBIDDEN');
    if (provider.name !== 'SIMULATOR') throw new HttpError(409, 'The simulator test endpoint is available only when NOTIFICATION_PROVIDER=SIMULATOR.', 'SIMULATOR_NOT_ACTIVE');
    return createAndDispatch({ organizationId: actor.organizationId, eventType: 'SIMULATOR_TEST', message, templateName: 'simulator_test', templateParameters: [message] });
  }

  async function updateSimulatorStatus(actor, id, status) {
    const notification = await get(actor, id);
    if (actor.role !== 'CUSTOMER_ADMIN' || notification.organizationId !== actor.organizationId) throw new HttpError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
    if (notification.provider !== 'SIMULATOR') throw new HttpError(409, 'Only simulator notifications can receive simulated delivery updates.', 'INVALID_SIMULATOR_TRANSITION');
    const allowed = notification.status === 'SIMULATED' ? ['DELIVERED', 'FAILED'] : notification.status === 'DELIVERED' ? ['READ'] : [];
    if (!allowed.includes(status)) throw new HttpError(409, `Cannot move a ${notification.status} notification to ${status}.`, 'INVALID_SIMULATOR_TRANSITION');
    return prisma.notification.update({ where: { id }, data: { status, ...(status === 'DELIVERED' ? { deliveredAt: clock() } : {}), ...(status === 'READ' ? { readAt: clock() } : {}), errorMessage: status === 'FAILED' ? 'Simulated delivery failure.' : null } });
  }

  async function applyMetaStatuses(statuses) {
    const results = [];
    for (const item of statuses) {
      if (!item?.id || !['sent', 'delivered', 'read', 'failed'].includes(item.status)) continue;
      const current = await prisma.notification.findFirst({ where: { providerMessageId: item.id, provider: 'META' } });
      if (!current) continue;
      const next = item.status.toUpperCase();
      const currentRank = STATUS_RANK[current.status] ?? -1;
      const nextRank = STATUS_RANK[next] ?? -1;
      if (nextRank <= currentRank || current.status === 'FAILED') continue;
      const errors = Array.isArray(item.errors) ? item.errors.map((entry) => entry.title || entry.message || entry.code).join('; ') : null;
      const updated = await prisma.notification.update({ where: { id: current.id }, data: { status: next, ...(next === 'SENT' ? { sentAt: current.sentAt || clock() } : {}), ...(next === 'DELIVERED' ? { deliveredAt: clock() } : {}), ...(next === 'READ' ? { readAt: clock() } : {}), ...(next === 'FAILED' ? { errorMessage: (errors || 'Meta reported message delivery failure.').slice(0, 1000) } : {}) } });
      results.push(updated.id);
    }
    return results;
  }

  async function getCapabilities(actor) {
    if (!actor || !['PLATFORM_ADMIN', 'CUSTOMER_ADMIN'].includes(actor.role)) throw new HttpError(403, 'You cannot view notification capabilities.', 'FORBIDDEN');
    return { provider: provider.name, simulatorEnabled: provider.name === 'SIMULATOR', canConfigureRecipient: actor.role === 'CUSTOMER_ADMIN' };
  }

  async function getRecipient(actor) {
    if (!actor || !actor.organizationId || actor.role !== 'CUSTOMER_ADMIN') throw new HttpError(403, 'Only the Customer Admin can view the WhatsApp recipient.', 'FORBIDDEN');
    return prisma.organization.findUnique({ where: { id: actor.organizationId }, select: { id: true, name: true, whatsappPhoneNumber: true } });
  }

  return { notifyOrderCreated, notifyOrderApproved, notifyPaymentRecorded, list, get, setRecipient, retry, simulatorTest, updateSimulatorStatus, applyMetaStatuses, getRecipient, getCapabilities };
}

module.exports = { createNotificationService };
