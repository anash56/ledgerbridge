const { Prisma } = require('@prisma/client');
const { HttpError } = require('../utils/http-error');
const { createAuditMetadata } = require('./audit.service');

const PAYMENT_INCLUDE = {
  invoice: {
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      currency: true,
      totalAmount: true,
      dueDate: true,
    },
  },
  recordedBy: {
    select: { id: true, name: true, email: true },
  },
};

function toPublicPayment(payment) {
  if (!payment) return payment;
  return {
    ...payment,
    amount: payment.amount.toString(),
    invoice: payment.invoice
      ? { ...payment.invoice, totalAmount: payment.invoice.totalAmount.toString() }
      : payment.invoice,
  };
}

function decimalAmount(value) {
  try {
    const amount = new Prisma.Decimal(String(value));
    if (!amount.isFinite() || !amount.greaterThan(0) || amount.decimalPlaces() > 2) {
      throw new Error('Invalid amount');
    }
    if (amount.greaterThan(new Prisma.Decimal('999999999999.99'))) {
      throw new Error('Amount too large');
    }
    return amount;
  } catch (_error) {
    throw new HttpError(400, 'Payment amount must be a positive amount with at most two decimal places.', 'INVALID_PAYMENT_AMOUNT');
  }
}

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

function paymentState(total, paid) {
  if (paid.greaterThanOrEqualTo(total)) return 'PAID';
  if (paid.greaterThan(0)) return 'PARTIALLY_PAID';
  return 'UNPAID';
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const raw = value instanceof Date ? value.toISOString() : String(value);
  const safe = /^[\s]*[=+@\-]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function createPaymentService({ prisma, clock = () => new Date() }) {
  async function createPayment(actor, input) {
    assertPermission(actor, 'PAYMENT_RECORD');
    const amount = decimalAmount(input.amount);
    const reference = input.reference ? input.reference.trim().toUpperCase() : null;
    const paidAt = input.paidAt || clock();

    if (input.mode !== 'CASH' && !reference) {
      throw new HttpError(400, 'A payment reference is required for UPI, NEFT, and CHEQUE payments.', 'PAYMENT_REFERENCE_REQUIRED');
    }
    if (paidAt > clock()) {
      throw new HttpError(400, 'Payment date cannot be in the future.', 'INVALID_PAYMENT_DATE');
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw`
          SELECT id FROM invoices
          WHERE id = ${input.invoiceId}::uuid
            AND organization_id = ${actor.organizationId}::uuid
          FOR UPDATE
        `;
        if (!locked.length) {
          throw new HttpError(404, 'Invoice not found.', 'INVOICE_NOT_FOUND');
        }

        const invoice = await tx.invoice.findFirst({
          where: { id: input.invoiceId, organizationId: actor.organizationId },
          select: { id: true, invoiceNumber: true, status: true, totalAmount: true, currency: true },
        });
        if (!invoice) throw new HttpError(404, 'Invoice not found.', 'INVOICE_NOT_FOUND');
        if (invoice.status !== 'APPROVED') {
          throw new HttpError(409, 'Payments can only be recorded against approved invoices.', 'INVOICE_NOT_PAYABLE');
        }

        const aggregate = await tx.payment.aggregate({
          where: { invoiceId: invoice.id, organizationId: actor.organizationId },
          _sum: { amount: true },
        });
        const alreadyPaid = aggregate._sum.amount || new Prisma.Decimal(0);
        const balance = invoice.totalAmount.minus(alreadyPaid);
        if (amount.greaterThan(balance)) {
          throw new HttpError(409, `Payment exceeds the outstanding balance of ${balance.toFixed(2)} ${invoice.currency}.`, 'PAYMENT_EXCEEDS_BALANCE');
        }

        const payment = await tx.payment.create({
          data: {
            organizationId: actor.organizationId,
            invoiceId: invoice.id,
            mode: input.mode,
            reference,
            amount,
            paidAt,
            recordedById: actor.id,
            notes: input.notes ?? null,
          },
          include: PAYMENT_INCLUDE,
        });

        const newPaid = alreadyPaid.plus(amount);
        await tx.auditLog.create({
          data: {
            organizationId: actor.organizationId,
            actorId: actor.id,
            action: 'PAYMENT_RECORDED',
            entityType: 'PAYMENT',
            entityId: payment.id,
            metadata: createAuditMetadata({
              after: {
                invoiceId: invoice.id,
                invoiceNumber: invoice.invoiceNumber,
                amount: amount.toString(),
                mode: input.mode,
                reference,
                totalPaid: newPaid.toString(),
                outstandingBalance: invoice.totalAmount.minus(newPaid).toString(),
              },
            }),
          },
        });

        return toPublicPayment(payment);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error.code === 'P2002') {
        throw new HttpError(409, 'This payment reference has already been used in your organization.', 'DUPLICATE_PAYMENT_REFERENCE');
      }
      if (error.code === 'P2034') {
        throw new HttpError(409, 'The invoice changed while recording this payment. Retry the request.', 'PAYMENT_CREATION_CONFLICT');
      }
      throw error;
    }
  }

  async function listPayments(actor, filters) {
    assertPermission(actor, 'PAYMENT_VIEW');
    const where = { organizationId: actor.organizationId };
    if (filters.mode) where.mode = filters.mode;
    if (filters.invoiceId) where.invoiceId = filters.invoiceId;
    if (filters.from || filters.to) {
      where.paidAt = {};
      if (filters.from) where.paidAt.gte = filters.from;
      if (filters.to) {
        const end = new Date(filters.to);
        end.setUTCHours(23, 59, 59, 999);
        where.paidAt.lte = end;
      }
    }

    const [payments, total] = await prisma.$transaction([
      prisma.payment.findMany({
        where,
        include: PAYMENT_INCLUDE,
        orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.payment.count({ where }),
    ]);

    return {
      payments: payments.map(toPublicPayment),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        pages: Math.ceil(total / filters.limit),
      },
    };
  }

  async function getPayment(actor, paymentId) {
    assertPermission(actor, 'PAYMENT_VIEW');
    const payment = await prisma.payment.findFirst({
      where: { id: paymentId, organizationId: actor.organizationId },
      include: PAYMENT_INCLUDE,
    });
    if (!payment) throw new HttpError(404, 'Payment not found.', 'PAYMENT_NOT_FOUND');
    return toPublicPayment(payment);
  }

  async function buildReconciliationRows(actor, filters) {
    assertPermission(actor, 'PAYMENT_VIEW');
    const where = {
      organizationId: actor.organizationId,
      status: 'APPROVED',
    };
    if (filters.from || filters.to) {
      where.dueDate = {};
      if (filters.from) where.dueDate.gte = filters.from;
      if (filters.to) where.dueDate.lte = filters.to;
    }

    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        payments: { where: { organizationId: actor.organizationId }, select: { amount: true } },
        order: { select: { id: true, orderNumber: true, totalAmount: true } },
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    });

    return invoices.map((invoice) => {
      const paid = invoice.payments.reduce(
        (sum, payment) => sum.plus(payment.amount),
        new Prisma.Decimal(0),
      );
      const balance = invoice.totalAmount.minus(paid);
      const ordered = invoice.order?.totalAmount ?? invoice.totalAmount;
      return {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        orderId: invoice.order.id,
        orderNumber: invoice.order.orderNumber,
        currency: invoice.currency,
        orderedAmount: ordered.toString(),
        invoicedAmount: invoice.totalAmount.toString(),
        invoiceAmount: invoice.totalAmount.toString(),
        paidAmount: paid.toString(),
        balanceDue: balance.toString(),
        outstandingAmount: balance.toString(),
        paymentStatus: paymentState(invoice.totalAmount, paid),
        dueDate: invoice.dueDate,
      };
    }).filter((row) => !filters.paymentStatus || row.paymentStatus === filters.paymentStatus);
  }

  function summarizeReconciliation(rows) {
    const totals = new Map();
    for (const row of rows) {
      const current = totals.get(row.currency) || {
        invoiceCount: 0,
        totalPaid: new Prisma.Decimal(0),
        totalOutstanding: new Prisma.Decimal(0),
      };
      current.invoiceCount += 1;
      current.totalPaid = current.totalPaid.plus(row.paidAmount);
      current.totalOutstanding = current.totalOutstanding.plus(row.outstandingAmount);
      totals.set(row.currency, current);
    }
    const byCurrency = [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, value]) => ({
      currency,
      invoiceCount: value.invoiceCount,
      totalPaid: value.totalPaid.toString(),
      totalOutstanding: value.totalOutstanding.toString(),
    }));
    const singleCurrency = byCurrency.length === 1 ? byCurrency[0] : null;
    return {
      invoiceCount: rows.length,
      byCurrency,
      // Preserve legacy fields for single-currency clients only. Null avoids false totals.
      totalPaid: singleCurrency?.totalPaid ?? null,
      totalOutstanding: singleCurrency?.totalOutstanding ?? null,
      currency: singleCurrency?.currency ?? null,
    };
  }

  async function getReconciliation(actor, filters) {
    const rows = await buildReconciliationRows(actor, filters);
    const start = (filters.page - 1) * filters.limit;
    const pageRows = rows.slice(start, start + filters.limit);
    return {
      invoices: pageRows,
      summary: summarizeReconciliation(rows),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total: rows.length,
        pages: Math.ceil(rows.length / filters.limit),
      },
    };
  }

  async function exportReconciliation(actor, filters) {
    const rows = await buildReconciliationRows(actor, filters);
    const columns = ['invoiceId', 'invoiceNumber', 'orderId', 'orderNumber', 'dueDate', 'currency', 'orderedAmount', 'invoiceAmount', 'invoicedAmount', 'paidAmount', 'balanceDue', 'outstandingAmount', 'paymentStatus'];
    const csv = [columns.join(','), ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(','))].join('\r\n');
    const datePart = (value) => value ? new Date(value).toISOString().slice(0, 10) : 'all';
    return {
      csv: `\uFEFF${csv}`,
      filename: `ledgerbridge-reconciliation-${datePart(filters.from)}-${datePart(filters.to)}.csv`,
    };
  }

  return { createPayment, listPayments, getPayment, getReconciliation, exportReconciliation };
}

module.exports = { createPaymentService, toPublicPayment, paymentState };
