const { Prisma } = require('@prisma/client');
const { HttpError } = require('../utils/http-error');
const { createAuditMetadata } = require('./audit.service');

const STATUS_RANK = Object.freeze({ QUEUED: 0, PENDING: 0, SIMULATED: 1, SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 });
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_WORKER_INTERVAL_MS = 3000;
const DEFAULT_WORKER_BATCH_SIZE = 10;

function createNotificationService({
  prisma,
  provider,
  clock = () => new Date(),
  logger = console,
  maxAttempts = Number.parseInt(process.env.NOTIFICATION_MAX_ATTEMPTS || String(DEFAULT_MAX_ATTEMPTS), 10),
}) {
  const retryLimit = Number.isInteger(maxAttempts) && maxAttempts > 0 ? maxAttempts : DEFAULT_MAX_ATTEMPTS;

  async function dispatch(notification) {
    try {
      const result = await provider.send({ notification });
      // A webhook may arrive before the send API response is persisted. Never
      // downgrade a callback-advanced state when that response comes back.
      const current = await prisma.notification.findUnique({ where: { id: notification.id } });
      if (!current) throw new Error('Notification disappeared during dispatch.');
      const resultStatus = result.status;
      const currentRank = STATUS_RANK[current.status] ?? -1;
      const resultRank = STATUS_RANK[resultStatus] ?? -1;
      if (current.providerMessageId && currentRank > resultRank) {
        return prisma.notification.update({
          where: { id: notification.id },
          data: { attemptCount: { increment: 1 } },
        });
      }
      return prisma.notification.update({
        where: { id: notification.id },
        data: {
          provider: provider.name,
          status: resultStatus,
          providerMessageId: result.providerMessageId,
          attemptCount: { increment: 1 },
          ...((resultStatus === 'SENT' || resultStatus === 'SIMULATED') ? { sentAt: current.sentAt || clock() } : {}),
          errorMessage: null,
        },
      });
    } catch (error) {
      logger.error?.('WhatsApp notification dispatch failed', { notificationId: notification.id, error: error.message });
      return prisma.notification.update({
        where: { id: notification.id },
        data: {
          provider: provider.name,
          status: 'FAILED',
          attemptCount: { increment: 1 },
          errorMessage: String(error.message || 'Notification delivery failed.').slice(0, 1000),
        },
      });
    }
  }

  async function claimRetry(id, recipient) {
    // updateMany with status+attemptCount in the WHERE clause is a compare-and-set:
    // only one concurrent retry request can claim the failed row.
    const latest = await prisma.notification.findUnique({ where: { id } });
    if (!latest) throw new HttpError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
    if (latest.status !== 'FAILED') throw new HttpError(409, 'Only failed notifications can be retried.', 'NOTIFICATION_NOT_RETRYABLE');
    if (latest.attemptCount >= retryLimit) {
      throw new HttpError(409, `Maximum delivery attempts (${retryLimit}) reached.`, 'NOTIFICATION_RETRY_LIMIT_REACHED');
    }
    const claimed = await prisma.notification.updateMany({
      where: { id, status: 'FAILED', attemptCount: latest.attemptCount },
      data: {
        recipient,
        status: 'PENDING',
        providerMessageId: null,
        sentAt: null,
        deliveredAt: null,
        readAt: null,
        errorMessage: null,
      },
    });
    if (claimed.count !== 1) {
      throw new HttpError(409, 'Another request has already claimed this notification retry.', 'NOTIFICATION_RETRY_IN_PROGRESS');
    }
    return prisma.notification.findUnique({ where: { id } });
  }

  async function createOutboxRecord({ organizationId, eventType, message, templateName, templateParameters = [], recipient, status }) {
    const destination = recipient || await prisma.organization.findUnique({
      where: { id: organizationId }, select: { whatsappPhoneNumber: true },
    }).then((row) => row?.whatsappPhoneNumber || null);
    if (!destination) {
      return prisma.notification.create({
        data: {
          organizationId,
          eventType,
          recipient: 'UNCONFIGURED',
          message,
          provider: provider.name,
          status: 'FAILED',
          payload: {
            templateName,
            templateParameters: templateParameters.map(String),
            language: process.env.META_WHATSAPP_TEMPLATE_LANGUAGE || 'en_US',
          },
          errorMessage: 'WhatsApp recipient is not configured for this organization.',
        },
      });
    }
    return prisma.notification.create({
      data: {
        organizationId,
        eventType,
        recipient: destination,
        message,
        provider: provider.name,
        status,
        payload: {
          templateName,
          templateParameters: templateParameters.map(String),
          language: process.env.META_WHATSAPP_TEMPLATE_LANGUAGE || 'en_US',
        },
      },
    });
  }

  async function createAndDispatch(params) {
    const notification = await createOutboxRecord({ ...params, status: 'PENDING' });
    if (notification.status === 'FAILED') return notification;
    return dispatch(notification);
  }

  async function claimQueuedNotifications(batchSize = DEFAULT_WORKER_BATCH_SIZE) {
    const now = clock();
    if (typeof prisma.$queryRaw === 'function') {
      return prisma.$queryRaw(Prisma.sql`
        WITH next_rows AS (
          SELECT "id"
          FROM "notifications"
          WHERE "status" = 'QUEUED'::"NotificationStatus"
          ORDER BY "created_at" ASC, "id" ASC
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "notifications" n
        SET "status" = 'PENDING'::"NotificationStatus", "updated_at" = ${now}
        FROM next_rows
        WHERE n."id" = next_rows."id"
        RETURNING
          n."id",
          n."organization_id" AS "organizationId",
          n."event_type" AS "eventType",
          n."recipient",
          n."message",
          n."provider",
          n."status",
          n."provider_message_id" AS "providerMessageId",
          n."error_message" AS "errorMessage",
          n."payload",
          n."attempt_count" AS "attemptCount",
          n."sent_at" AS "sentAt",
          n."delivered_at" AS "deliveredAt",
          n."read_at" AS "readAt",
          n."created_at" AS "createdAt",
          n."updated_at" AS "updatedAt"
      `);
    }

    const candidates = await prisma.notification.findMany({
      where: { status: 'QUEUED' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: batchSize,
    });
    const claimed = [];
    for (const candidate of candidates) {
      const updated = await prisma.notification.updateMany({
        where: { id: candidate.id, status: 'QUEUED' },
        data: { status: 'PENDING', updatedAt: now },
      });
      if (updated.count === 1) {
        claimed.push({ ...candidate, status: 'PENDING', updatedAt: now });
      }
    }
    return claimed;
  }

  async function processOutboxOnce({ batchSize = DEFAULT_WORKER_BATCH_SIZE } = {}) {
    const claimed = await claimQueuedNotifications(batchSize);
    if (!claimed.length) return [];
    return Promise.all(claimed.map((notification) => dispatch(notification)));
  }

  function triggerImmediateTick() {
    // Non-awaited background tick so queued notifications dispatch promptly without delaying the HTTP response.
    setImmediate(() => {
      processOutboxOnce().catch((error) => {
        logger.error?.('Notification outbox immediate tick failed', { error: error.message });
      });
    });
  }

  function startWorker({ intervalMs = DEFAULT_WORKER_INTERVAL_MS, batchSize = DEFAULT_WORKER_BATCH_SIZE } = {}) {
    const run = () => {
      processOutboxOnce({ batchSize }).catch((error) => {
        logger.error?.('Notification outbox worker poll failed', { error: error.message });
      });
    };
    const timer = setInterval(run, intervalMs);
    timer.unref?.();
    run();
    return {
      stop() {
        clearInterval(timer);
      },
    };
  }

  async function enqueueNotification(params) {
    const notification = await createOutboxRecord({ ...params, status: 'QUEUED' });
    if (notification.status === 'QUEUED') {
      triggerImmediateTick();
    }
    return notification;
  }

  async function notifyOrderCreated({ organizationId, orderNumber, totalAmount, currency = 'INR' }) {
    const message = `LedgerBridge: Order ${orderNumber} has been placed. Total: ${currency} ${totalAmount}. Status: Pending.`;
    return enqueueNotification({ organizationId, eventType: 'ORDER_PLACED', message, templateName: process.env.META_ORDER_TEMPLATE_NAME || 'ledgerbridge_order_update', templateParameters: ['Order placed', orderNumber, `${currency} ${totalAmount}`, 'Pending'] });
  }

  async function notifyOrderApproved({ organizationId, orderNumber, totalAmount, currency = 'INR' }) {
    const message = `LedgerBridge: Order ${orderNumber} has been approved. Total: ${currency} ${totalAmount}.`;
    return enqueueNotification({ organizationId, eventType: 'ORDER_APPROVED', message, templateName: process.env.META_ORDER_TEMPLATE_NAME || 'ledgerbridge_order_update', templateParameters: ['Order approved', orderNumber, `${currency} ${totalAmount}`, 'Approved'] });
  }

  async function notifyPaymentRecorded({ organizationId, invoiceNumber, amount, currency = 'INR', mode, reference }) {
    const message = `LedgerBridge: Payment of ${currency} ${amount} recorded for invoice ${invoiceNumber} via ${mode}${reference ? ` (Ref: ${reference})` : ''}.`;
    return enqueueNotification({ organizationId, eventType: 'PAYMENT_RECORDED', message, templateName: process.env.META_PAYMENT_TEMPLATE_NAME || 'ledgerbridge_payment_recorded', templateParameters: [invoiceNumber, `${currency} ${amount}`, mode, reference || 'Not provided'] });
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
      const previous = await tx.organization.findUnique({ where: { id: actor.organizationId }, select: { whatsappPhoneNumber: true } });
      const organization = await tx.organization.update({ where: { id: actor.organizationId }, data: { whatsappPhoneNumber: phoneNumber }, select: { id: true, name: true, whatsappPhoneNumber: true } });
      await tx.auditLog.create({ data: { organizationId: actor.organizationId, actorId: actor.id, action: 'WHATSAPP_RECIPIENT_UPDATED', entityType: 'ORGANIZATION', entityId: actor.organizationId, metadata: createAuditMetadata({ before: { whatsappPhoneNumber: previous?.whatsappPhoneNumber ?? null }, after: { whatsappPhoneNumber: organization.whatsappPhoneNumber } }) } });
      return organization;
    });
  }

  async function retry(actor, id) {
    if (!actor || !['PLATFORM_ADMIN', 'CUSTOMER_ADMIN'].includes(actor.role)) throw new HttpError(403, 'Only administrators can retry notifications.', 'FORBIDDEN');
    const notification = await get(actor, id);
    if (actor.role !== 'PLATFORM_ADMIN' && notification.organizationId !== actor.organizationId) throw new HttpError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
    if (notification.provider !== provider.name) throw new HttpError(409, 'The active notification provider differs from the original provider.', 'NOTIFICATION_PROVIDER_MISMATCH');
    let recipient = notification.recipient;
    if (recipient === 'UNCONFIGURED') {
      const organization = await prisma.organization.findUnique({ where: { id: notification.organizationId }, select: { whatsappPhoneNumber: true } });
      recipient = organization?.whatsappPhoneNumber;
      if (!recipient) throw new HttpError(409, 'Configure an organization WhatsApp recipient before retrying.', 'WHATSAPP_RECIPIENT_REQUIRED');
    }
    const pending = await claimRetry(id, recipient);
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
    const data = { status, ...(status === 'DELIVERED' ? { deliveredAt: clock() } : {}), ...(status === 'READ' ? { readAt: clock() } : {}), errorMessage: status === 'FAILED' ? 'Simulated delivery failure.' : null };
    const updated = await prisma.notification.updateMany({ where: { id, organizationId: actor.organizationId, status: notification.status }, data });
    if (updated.count !== 1) throw new HttpError(409, 'Notification state changed. Refresh and try again.', 'NOTIFICATION_STATE_CONFLICT');
    return get(actor, id);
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
      // FAILED is terminal; SENT/DELIVERED/READ callbacks are strictly monotonic.
      if (nextRank <= currentRank || current.status === 'FAILED') continue;
      const errors = Array.isArray(item.errors) ? item.errors.map((entry) => entry.title || entry.message || entry.code).join('; ') : null;
      const data = {
        status: next,
        ...(next === 'SENT' ? { sentAt: current.sentAt || clock() } : {}),
        ...(next === 'DELIVERED' ? { deliveredAt: current.deliveredAt || clock() } : {}),
        ...(next === 'READ' ? { readAt: current.readAt || clock() } : {}),
        ...(next === 'FAILED' ? { errorMessage: (errors || 'Meta reported message delivery failure.').slice(0, 1000) } : {}),
      };
      // Optimistic compare-and-set prevents a stale callback from overwriting
      // a later state written by another webhook request.
      const updated = await prisma.notification.updateMany({
        where: { id: current.id, status: current.status, providerMessageId: item.id, provider: 'META' },
        data,
      });
      if (updated.count === 1) results.push(current.id);
    }
    return results;
  }

  async function getCapabilities(actor) {
    if (!actor || !['PLATFORM_ADMIN', 'CUSTOMER_ADMIN'].includes(actor.role)) throw new HttpError(403, 'You cannot view notification capabilities.', 'FORBIDDEN');
    return { provider: provider.name, simulatorEnabled: provider.name === 'SIMULATOR', canConfigureRecipient: actor.role === 'CUSTOMER_ADMIN', maxAttempts: retryLimit };
  }

  async function getRecipient(actor) {
    if (!actor || !actor.organizationId || actor.role !== 'CUSTOMER_ADMIN') throw new HttpError(403, 'Only the Customer Admin can view the WhatsApp recipient.', 'FORBIDDEN');
    return prisma.organization.findUnique({ where: { id: actor.organizationId }, select: { id: true, name: true, whatsappPhoneNumber: true } });
  }

  return { notifyOrderCreated, notifyOrderApproved, notifyPaymentRecorded, processOutboxOnce, startWorker, list, get, setRecipient, retry, simulatorTest, updateSimulatorStatus, applyMetaStatuses, getRecipient, getCapabilities };
}

module.exports = { createNotificationService, STATUS_RANK, DEFAULT_MAX_ATTEMPTS };
