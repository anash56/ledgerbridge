const { Prisma } = require('@prisma/client');
const { HttpError } = require('../utils/http-error');
const { createAuditMetadata } = require('./audit.service');

const ORDER_INCLUDE = {
  items: { orderBy: { id: 'asc' } },
  createdBy: { select: { id: true, name: true, email: true } },
  approvedBy: { select: { id: true, name: true, email: true } },
};

function money(value) {
  try {
    const parsed = new Prisma.Decimal(value);
    if (!parsed.isFinite() || parsed.isNegative()) throw new Error('Invalid amount');
    return parsed;
  } catch (_error) {
    throw new HttpError(400, 'Amounts must be valid non-negative numbers.', 'INVALID_AMOUNT');
  }
}

function calculateOrder(items, taxRate) {
  const normalizedItems = items.map((item) => {
    const quantity = new Prisma.Decimal(item.quantity);
    const unitPrice = money(item.unitPrice);
    const lineTotal = quantity.mul(unitPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    return { description: item.description, quantity, unitPrice, lineTotal };
  });

  const subtotal = normalizedItems.reduce((sum, item) => sum.plus(item.lineTotal), new Prisma.Decimal(0)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const rate = new Prisma.Decimal(taxRate).div(100);
  const taxAmount = subtotal.mul(rate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const totalAmount = subtotal.plus(taxAmount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return { items: normalizedItems, subtotal, taxAmount, totalAmount };
}

function toPublicOrder(order) {
  if (!order) return order;
  return {
    ...order,
    subtotal: order.subtotal.toString(),
    taxAmount: order.taxAmount.toString(),
    totalAmount: order.totalAmount.toString(),
    items: order.items.map((item) => ({
      ...item,
      quantity: item.quantity.toString(),
      unitPrice: item.unitPrice.toString(),
      lineTotal: item.lineTotal.toString(),
    })),
  };
}

function createOrderService({ prisma, clock = () => new Date() }) {
  function assertTenantActor(actor) {
    if (!actor || !actor.organizationId || !['CUSTOMER_ADMIN', 'TEAM_MEMBER'].includes(actor.role)) {
      throw new HttpError(403, 'An organization user is required for this operation.', 'FORBIDDEN');
    }
  }

  function assertPermission(actor, code) {
    assertTenantActor(actor);
    if (actor.role === 'CUSTOMER_ADMIN') return;
    if (!(actor.permissions || []).includes(code)) {
      throw new HttpError(403, 'You do not have permission to perform this action.', 'PERMISSION_REQUIRED');
    }
  }

  async function nextOrderNumber(tx, organizationId) {
    // A transaction-scoped advisory lock prevents concurrent requests in one organization
    // from generating the same sequence number. Hashing the UUID produces a stable lock key.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}))`;
    const latest = await tx.order.findFirst({
      where: { organizationId },
      orderBy: [{ createdAt: 'desc' }, { orderNumber: 'desc' }],
      select: { orderNumber: true },
    });
    const lastSequence = latest ? Number(latest.orderNumber.split('-').at(-1)) : 0;
    const sequence = Number.isSafeInteger(lastSequence) ? lastSequence + 1 : 1;
    return `ORD-${clock().getUTCFullYear()}-${String(sequence).padStart(6, '0')}`;
  }

  async function createOrder(actor, input) {
    assertPermission(actor, 'ORDER_CREATE');
    const calculated = calculateOrder(input.items, input.taxRate);
    return prisma.$transaction(async (tx) => {
      const orderNumber = await nextOrderNumber(tx, actor.organizationId);
      const order = await tx.order.create({
        data: {
          organizationId: actor.organizationId,
          orderNumber,
          status: 'PENDING',
          currency: 'INR',
          subtotal: calculated.subtotal,
          taxAmount: calculated.taxAmount,
          totalAmount: calculated.totalAmount,
          notes: input.notes ?? null,
          createdById: actor.id,
          items: { create: calculated.items },
        },
        include: ORDER_INCLUDE,
      });
      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorId: actor.id,
          action: 'ORDER_CREATED',
          entityType: 'ORDER',
          entityId: order.id,
          metadata: createAuditMetadata({
            after: {
              orderNumber,
              status: order.status,
              subtotal: calculated.subtotal.toString(),
              taxAmount: calculated.taxAmount.toString(),
              totalAmount: calculated.totalAmount.toString(),
              itemCount: calculated.items.length,
              notes: order.notes,
            },
          }),
        },
      });
      return toPublicOrder(order);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async function listOrders(actor, filters) {
    assertPermission(actor, 'ORDER_VIEW');
    const where = { organizationId: actor.organizationId };
    if (filters.status) where.status = filters.status;
    if (filters.from || filters.to) {
      where.createdAt = {};
      if (filters.from) where.createdAt.gte = filters.from;
      if (filters.to) {
        const exclusiveTo = new Date(filters.to);
        exclusiveTo.setUTCHours(23, 59, 59, 999);
        where.createdAt.lte = exclusiveTo;
      }
    }
    const [orders, total] = await prisma.$transaction([
      prisma.order.findMany({
        where,
        include: ORDER_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.order.count({ where }),
    ]);
    return { orders: orders.map(toPublicOrder), pagination: { page: filters.page, limit: filters.limit, total, pages: Math.ceil(total / filters.limit) } };
  }

  async function getOrder(actor, orderId) {
    assertPermission(actor, 'ORDER_VIEW');
    const order = await prisma.order.findFirst({
      where: { id: orderId, organizationId: actor.organizationId },
      include: ORDER_INCLUDE,
    });
    if (!order) throw new HttpError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    return toPublicOrder(order);
  }

  async function updateOrder(actor, orderId, input) {
    assertPermission(actor, 'ORDER_CREATE');
    const existing = await prisma.order.findFirst({ where: { id: orderId, organizationId: actor.organizationId } });
    if (!existing) throw new HttpError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (existing.status !== 'PENDING') throw new HttpError(409, 'Only pending orders can be edited.', 'ORDER_NOT_EDITABLE');
    const currentItems = input.items ?? (await prisma.orderItem.findMany({ where: { orderId } })).map((item) => ({
      description: item.description, quantity: item.quantity.toString(), unitPrice: item.unitPrice.toString(),
    }));
    const taxRate = input.taxRate ?? (existing.subtotal.isZero() ? 0 : existing.taxAmount.div(existing.subtotal).mul(100).toNumber());
    const calculated = calculateOrder(currentItems, taxRate);

    return prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: existing.id, organizationId: actor.organizationId, status: 'PENDING' },
        data: {
          subtotal: calculated.subtotal,
          taxAmount: calculated.taxAmount,
          totalAmount: calculated.totalAmount,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      });
      if (updated.count !== 1) {
        throw new HttpError(409, 'Only pending orders can be edited.', 'ORDER_NOT_EDITABLE');
      }
      if (input.items) {
        await tx.orderItem.deleteMany({ where: { orderId: existing.id } });
        await tx.orderItem.createMany({
          data: calculated.items.map((item) => ({ ...item, orderId: existing.id })),
        });
      }
      const changed = await tx.order.findFirst({
        where: { id: existing.id, organizationId: actor.organizationId },
        include: ORDER_INCLUDE,
      });
      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorId: actor.id,
          action: 'ORDER_UPDATED',
          entityType: 'ORDER',
          entityId: existing.id,
          metadata: createAuditMetadata({
            before: {
              subtotal: existing.subtotal.toString(),
              taxAmount: existing.taxAmount.toString(),
              totalAmount: existing.totalAmount.toString(),
              notes: existing.notes ?? null,
            },
            after: {
              subtotal: changed.subtotal.toString(),
              taxAmount: changed.taxAmount.toString(),
              totalAmount: changed.totalAmount.toString(),
              notes: changed.notes ?? null,
              itemCount: changed.items?.length ?? calculated.items.length,
            },
          }),
        },
      });
      return toPublicOrder(changed);
    });
  }

  async function decideOrder(actor, orderId, decision, reason) {
    assertPermission(actor, 'ORDER_APPROVE');
    return prisma.$transaction(async (tx) => {
      const existing = await tx.order.findFirst({ where: { id: orderId, organizationId: actor.organizationId } });
      if (!existing) throw new HttpError(404, 'Order not found.', 'ORDER_NOT_FOUND');
      if (existing.status !== 'PENDING') throw new HttpError(409, 'Only pending orders can be approved or rejected.', 'ORDER_NOT_PENDING');
      const updated = await tx.order.update({
        where: { id: existing.id },
        data: decision === 'APPROVE'
          ? { status: 'APPROVED', approvedById: actor.id, approvedAt: clock() }
          : { status: 'REJECTED', approvedById: actor.id, approvedAt: clock() },
        include: ORDER_INCLUDE,
      });
      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorId: actor.id,
          action: decision === 'APPROVE' ? 'ORDER_APPROVED' : 'ORDER_REJECTED',
          entityType: 'ORDER',
          entityId: existing.id,
          metadata: createAuditMetadata({
            before: {
              orderNumber: existing.orderNumber,
              status: existing.status,
              approvedById: existing.approvedById ?? null,
              approvedAt: existing.approvedAt ?? null,
            },
            after: {
              orderNumber: updated.orderNumber,
              status: updated.status,
              approvedById: updated.approvedById ?? null,
              approvedAt: updated.approvedAt ?? null,
              reason: reason || null,
            },
          }),
        },
      });
      return toPublicOrder(updated);
    });
  }

  return { createOrder, listOrders, getOrder, updateOrder, decideOrder };
}

module.exports = { createOrderService, calculateOrder, toPublicOrder };
