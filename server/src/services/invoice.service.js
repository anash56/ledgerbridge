
const { Prisma } = require('@prisma/client');
const { HttpError } = require('../utils/http-error');

const INVOICE_INCLUDE = {
  items: { orderBy: { id: 'asc' } },
  order: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
      createdAt: true,
    },
  },
  createdBy: {
    select: { id: true, name: true, email: true },
  },
  approvedBy: {
    select: { id: true, name: true, email: true },
  },
};

function toPublicInvoice(invoice) {
  if (!invoice) return invoice;

  return {
    ...invoice,
    subtotal: invoice.subtotal.toString(),
    taxAmount: invoice.taxAmount.toString(),
    totalAmount: invoice.totalAmount.toString(),
    items: invoice.items.map((item) => ({
      ...item,
      quantity: item.quantity.toString(),
      unitPrice: item.unitPrice.toString(),
      lineTotal: item.lineTotal.toString(),
    })),
  };
}

function createInvoiceService({ prisma, clock = () => new Date() }) {
  function assertTenantActor(actor) {
    if (
      !actor ||
      !actor.organizationId ||
      !['CUSTOMER_ADMIN', 'TEAM_MEMBER'].includes(actor.role)
    ) {
      throw new HttpError(
        403,
        'An organization user is required for this operation.',
        'FORBIDDEN'
      );
    }
  }

  function assertPermission(actor, code) {
    assertTenantActor(actor);

    // Customer Admins have all organization-level permissions.
    if (actor.role === 'CUSTOMER_ADMIN') return;

    if (!(actor.permissions || []).includes(code)) {
      throw new HttpError(
        403,
        'You do not have permission to perform this action.',
        'PERMISSION_REQUIRED'
      );
    }
  }

  async function nextInvoiceNumber(tx, organizationId) {
    const year = clock().getUTCFullYear();
    const prefix = `INV-${year}-`;

    // Serialize invoice-number generation for this organization.
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtext(${organizationId}))
    `;

    // Only consider invoices from the current numbering year.
    const latest = await tx.invoice.findFirst({
      where: {
        organizationId,
        invoiceNumber: {
          startsWith: prefix,
        },
      },
      orderBy: [
        { invoiceNumber: 'desc' },
      ],
      select: {
        invoiceNumber: true,
      },
    });

    const lastSequence = latest
      ? Number(latest.invoiceNumber.split('-').at(-1))
      : 0;

    if (!Number.isSafeInteger(lastSequence) || lastSequence < 0) {
      throw new HttpError(
        500,
        'Unable to generate the next invoice number.',
        'INVOICE_NUMBER_GENERATION_FAILED'
      );
    }

    const sequence = lastSequence + 1;

    return `${prefix}${String(sequence).padStart(6, '0')}`;
  }

  async function createInvoice(actor, input) {
    assertPermission(actor, 'INVOICE_CREATE');

    try {
      return await prisma.$transaction(
        async (tx) => {
          const order = await tx.order.findFirst({
            where: {
              id: input.orderId,
              organizationId: actor.organizationId,
            },
            include: {
              items: {
                orderBy: { id: 'asc' },
              },
            },
          });

          if (!order) {
            throw new HttpError(
              404,
              'Order not found.',
              'ORDER_NOT_FOUND'
            );
          }

          // Check for an existing invoice before checking order status.
          if (order.status === 'INVOICED') {
            const existing = await tx.invoice.findUnique({
              where: { orderId: order.id },
              select: { id: true },
            });

            if (existing) {
              throw new HttpError(
                409,
                'An invoice already exists for this order.',
                'INVOICE_ALREADY_EXISTS'
              );
            }
          }

          const existing = await tx.invoice.findUnique({
            where: { orderId: order.id },
            select: { id: true },
          });

          if (existing) {
            throw new HttpError(
              409,
              'An invoice already exists for this order.',
              'INVOICE_ALREADY_EXISTS'
            );
          }

          if (order.status !== 'APPROVED') {
            throw new HttpError(
              409,
              'Only approved orders can be invoiced.',
              'ORDER_NOT_INVOICEABLE'
            );
          }

          const invoiceNumber = await nextInvoiceNumber(
            tx,
            actor.organizationId
          );

          const invoice = await tx.invoice.create({
            data: {
              organizationId: actor.organizationId,
              orderId: order.id,
              invoiceNumber,
              status: 'DRAFT',
              currency: order.currency,
              subtotal: order.subtotal,
              taxAmount: order.taxAmount,
              totalAmount: order.totalAmount,
              dueDate: input.dueDate ?? null,
              createdById: actor.id,
              items: {
                create: order.items.map((item) => ({
                  description: item.description,
                  quantity: item.quantity,
                  unitPrice: item.unitPrice,
                  lineTotal: item.lineTotal,
                })),
              },
            },
          });

          // The order must still be APPROVED when the invoice is created.
          const changed = await tx.order.updateMany({
            where: {
              id: order.id,
              organizationId: actor.organizationId,
              status: 'APPROVED',
            },
            data: {
              status: 'INVOICED',
            },
          });

          if (changed.count !== 1) {
            throw new HttpError(
              409,
              'Order is no longer available for invoicing.',
              'ORDER_NOT_INVOICEABLE'
            );
          }

          await tx.auditLog.create({
            data: {
              organizationId: actor.organizationId,
              actorId: actor.id,
              action: 'INVOICE_CREATED',
              entityType: 'INVOICE',
              entityId: invoice.id,
              metadata: {
                invoiceNumber,
                orderId: order.id,
                orderNumber: order.orderNumber,
                totalAmount: order.totalAmount.toString(),
              },
            },
          });

          // Fetch again so the response contains the final order status.
          const createdInvoice = await tx.invoice.findFirst({
            where: {
              id: invoice.id,
              organizationId: actor.organizationId,
            },
            include: INVOICE_INCLUDE,
          });

          return toPublicInvoice(createdInvoice);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        }
      );
    } catch (error) {
      if (error instanceof HttpError) throw error;

      if (error.code === 'P2002') {
        throw new HttpError(
          409,
          'An invoice already exists for this order.',
          'INVOICE_ALREADY_EXISTS'
        );
      }

      if (error.code === 'P2034') {
        throw new HttpError(
          409,
          'The order changed during invoice creation. Retry the request.',
          'INVOICE_CREATION_CONFLICT'
        );
      }

      throw error;
    }
  }

  async function listInvoices(actor, filters) {
    assertPermission(actor, 'INVOICE_VIEW');

    const where = {
      organizationId: actor.organizationId,
    };

    if (filters.status) {
      where.status = filters.status;
    }

    if (filters.from || filters.to) {
      where.createdAt = {};

      if (filters.from) {
        where.createdAt.gte = filters.from;
      }

      if (filters.to) {
        const exclusiveTo = new Date(filters.to);
        exclusiveTo.setUTCHours(23, 59, 59, 999);
        where.createdAt.lte = exclusiveTo;
      }
    }

    const [invoices, total] = await prisma.$transaction([
      prisma.invoice.findMany({
        where,
        include: INVOICE_INCLUDE,
        orderBy: [
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.invoice.count({ where }),
    ]);

    return {
      invoices: invoices.map(toPublicInvoice),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        pages: Math.ceil(total / filters.limit),
      },
    };
  }

  async function getInvoice(actor, invoiceId) {
    assertPermission(actor, 'INVOICE_VIEW');

    const invoice = await prisma.invoice.findFirst({
      where: {
        id: invoiceId,
        organizationId: actor.organizationId,
      },
      include: INVOICE_INCLUDE,
    });

    if (!invoice) {
      throw new HttpError(
        404,
        'Invoice not found.',
        'INVOICE_NOT_FOUND'
      );
    }

    return toPublicInvoice(invoice);
  }

  async function updateInvoice(actor, invoiceId, input) {
    // INVOICE_CREATE also grants management of draft invoice details.
    assertPermission(actor, 'INVOICE_CREATE');

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.invoice.findFirst({
        where: {
          id: invoiceId,
          organizationId: actor.organizationId,
        },
        select: {
          id: true,
          status: true,
          dueDate: true,
        },
      });

      if (!existing) {
        throw new HttpError(
          404,
          'Invoice not found.',
          'INVOICE_NOT_FOUND'
        );
      }

      if (existing.status !== 'DRAFT') {
        throw new HttpError(
          409,
          'Only draft invoices can be edited.',
          'INVOICE_NOT_EDITABLE'
        );
      }

      const changed = await tx.invoice.updateMany({
        where: {
          id: existing.id,
          organizationId: actor.organizationId,
          status: 'DRAFT',
        },
        data: {
          dueDate: input.dueDate,
        },
      });

      if (changed.count !== 1) {
        throw new HttpError(
          409,
          'Invoice is no longer editable.',
          'INVOICE_NOT_EDITABLE'
        );
      }

      const invoice = await tx.invoice.findFirst({
        where: {
          id: existing.id,
          organizationId: actor.organizationId,
        },
        include: INVOICE_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorId: actor.id,
          action: 'INVOICE_UPDATED',
          entityType: 'INVOICE',
          entityId: existing.id,
          metadata: {
            previousDueDate: existing.dueDate
              ? existing.dueDate.toISOString()
              : null,
            newDueDate: input.dueDate
              ? input.dueDate.toISOString()
              : null,
            fields: Object.keys(input),
          },
        },
      });

      return invoice;
    });

    return toPublicInvoice(result);
  }

  async function approveInvoice(actor, invoiceId) {
    assertPermission(actor, 'INVOICE_APPROVE');

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.invoice.findFirst({
        where: {
          id: invoiceId,
          organizationId: actor.organizationId,
        },
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
        },
      });

      if (!existing) {
        throw new HttpError(
          404,
          'Invoice not found.',
          'INVOICE_NOT_FOUND'
        );
      }

      if (existing.status !== 'DRAFT') {
        throw new HttpError(
          409,
          'Only draft invoices can be approved.',
          'INVOICE_NOT_DRAFT'
        );
      }

      const changed = await tx.invoice.updateMany({
        where: {
          id: existing.id,
          organizationId: actor.organizationId,
          status: 'DRAFT',
        },
        data: {
          status: 'APPROVED',
          approvedById: actor.id,
          approvedAt: clock(),
        },
      });

      if (changed.count !== 1) {
        throw new HttpError(
          409,
          'Invoice is no longer in draft status.',
          'INVOICE_NOT_DRAFT'
        );
      }

      const invoice = await tx.invoice.findFirst({
        where: {
          id: existing.id,
          organizationId: actor.organizationId,
        },
        include: INVOICE_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorId: actor.id,
          action: 'INVOICE_APPROVED',
          entityType: 'INVOICE',
          entityId: existing.id,
          metadata: {
            invoiceNumber: existing.invoiceNumber,
          },
        },
      });

      return invoice;
    });

    return toPublicInvoice(result);
  }

  return {
    createInvoice,
    listInvoices,
    getInvoice,
    updateInvoice,
    approveInvoice,
  };
}

module.exports = {
  createInvoiceService,
  toPublicInvoice,
};
