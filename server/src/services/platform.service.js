const { Prisma } = require('@prisma/client');
const { HttpError } = require('../utils/http-error');
const { toPublicOrder } = require('./order.service');
const { paymentState } = require('./payment.service');

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const raw = value instanceof Date ? value.toISOString() : String(value);
  const safe = /^[\s]*[=+@\-]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function createPlatformService({ prisma }) {
  function assertPlatformAdmin(actor) {
    if (!actor || actor.role !== 'PLATFORM_ADMIN') {
      throw new HttpError(403, 'Only Platform Admins can access platform-wide data.', 'FORBIDDEN');
    }
  }

  async function listOrders(actor, filters) {
    assertPlatformAdmin(actor);
    const where = {};
    if (filters.organizationId) where.organizationId = filters.organizationId;
    if (filters.status) where.status = filters.status;
    if (filters.from || filters.to) {
      where.createdAt = {};
      if (filters.from) where.createdAt.gte = filters.from;
      if (filters.to) {
        const end = new Date(filters.to);
        end.setUTCHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
    const term = filters.q?.trim();
    if (term) {
      const contains = { contains: term, mode: 'insensitive' };
      where.OR = [
        { orderNumber: contains },
        { notes: contains },
        { organization: { name: contains } },
        { organization: { slug: contains } },
        { createdBy: { name: contains } },
        { createdBy: { email: contains } },
      ];
    }

    const [orders, total] = await prisma.$transaction([
      prisma.order.findMany({
        where,
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          items: { orderBy: { id: 'asc' } },
          createdBy: { select: { id: true, name: true, email: true } },
          approvedBy: { select: { id: true, name: true, email: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.order.count({ where }),
    ]);

    return {
      orders: orders.map((order) => ({
        ...toPublicOrder(order),
        organizationName: order.organization?.name || null,
      })),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        pages: Math.ceil(total / filters.limit),
      },
    };
  }

  async function buildPlatformReconciliationRows(actor, filters) {
    assertPlatformAdmin(actor);
    const where = { status: 'APPROVED' };
    if (filters.organizationId) where.organizationId = filters.organizationId;
    if (filters.from || filters.to) {
      where.dueDate = {};
      if (filters.from) where.dueDate.gte = filters.from;
      if (filters.to) where.dueDate.lte = filters.to;
    }
    const term = filters.q?.trim();
    if (term) {
      const contains = { contains: term, mode: 'insensitive' };
      where.OR = [
        { invoiceNumber: contains },
        { order: { orderNumber: contains } },
        { organization: { name: contains } },
        { organization: { slug: contains } },
      ];
    }

    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        payments: { select: { amount: true } },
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
        organizationId: invoice.organizationId,
        organizationName: invoice.organization?.name || null,
        organization: invoice.organization || null,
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

  function groupTotalsByOrganization(rows) {
    const map = new Map();
    for (const row of rows) {
      const key = `${row.organizationId}:${row.currency}`;
      const current = map.get(key) || {
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        currency: row.currency,
        invoiceCount: 0,
        ordered: new Prisma.Decimal(0),
        invoiced: new Prisma.Decimal(0),
        paid: new Prisma.Decimal(0),
        balanceDue: new Prisma.Decimal(0),
      };
      current.invoiceCount += 1;
      current.ordered = current.ordered.plus(row.orderedAmount);
      current.invoiced = current.invoiced.plus(row.invoicedAmount);
      current.paid = current.paid.plus(row.paidAmount);
      current.balanceDue = current.balanceDue.plus(row.balanceDue);
      map.set(key, current);
    }

    return [...map.values()]
      .sort((a, b) => (a.organizationName || '').localeCompare(b.organizationName || '') || a.currency.localeCompare(b.currency))
      .map((entry) => ({
        organizationId: entry.organizationId,
        organizationName: entry.organizationName,
        currency: entry.currency,
        invoiceCount: entry.invoiceCount,
        ordered: entry.ordered.toString(),
        invoiced: entry.invoiced.toString(),
        paid: entry.paid.toString(),
        balanceDue: entry.balanceDue.toString(),
      }));
  }

  async function getReconciliation(actor, filters) {
    const rows = await buildPlatformReconciliationRows(actor, filters);
    const start = (filters.page - 1) * filters.limit;
    const pageRows = rows.slice(start, start + filters.limit);

    const byCurrencyMap = new Map();
    for (const row of rows) {
      const cur = byCurrencyMap.get(row.currency) || {
        currency: row.currency,
        invoiceCount: 0,
        totalOrdered: new Prisma.Decimal(0),
        totalInvoiced: new Prisma.Decimal(0),
        totalPaid: new Prisma.Decimal(0),
        totalBalanceDue: new Prisma.Decimal(0),
      };
      cur.invoiceCount += 1;
      cur.totalOrdered = cur.totalOrdered.plus(row.orderedAmount);
      cur.totalInvoiced = cur.totalInvoiced.plus(row.invoicedAmount);
      cur.totalPaid = cur.totalPaid.plus(row.paidAmount);
      cur.totalBalanceDue = cur.totalBalanceDue.plus(row.balanceDue);
      byCurrencyMap.set(row.currency, cur);
    }

    const byCurrency = [...byCurrencyMap.values()]
      .sort((a, b) => a.currency.localeCompare(b.currency))
      .map((entry) => ({
        currency: entry.currency,
        invoiceCount: entry.invoiceCount,
        totalOrdered: entry.totalOrdered.toString(),
        totalInvoiced: entry.totalInvoiced.toString(),
        totalPaid: entry.totalPaid.toString(),
        totalBalanceDue: entry.totalBalanceDue.toString(),
        totalOutstanding: entry.totalBalanceDue.toString(),
      }));

    return {
      invoices: pageRows,
      organizationTotals: groupTotalsByOrganization(rows),
      summary: {
        invoiceCount: rows.length,
        byCurrency,
      },
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total: rows.length,
        pages: Math.ceil(rows.length / filters.limit),
      },
    };
  }

  async function exportReconciliation(actor, filters) {
    const rows = await buildPlatformReconciliationRows(actor, filters);
    const columns = [
      'organizationName',
      'organizationId',
      'invoiceId',
      'invoiceNumber',
      'orderId',
      'orderNumber',
      'dueDate',
      'currency',
      'orderedAmount',
      'invoicedAmount',
      'paidAmount',
      'balanceDue',
      'paymentStatus',
    ];
    const csv = [
      columns.join(','),
      ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(',')),
    ].join('\r\n');
    const datePart = (value) => (value ? new Date(value).toISOString().slice(0, 10) : 'all');
    return {
      csv: `\uFEFF${csv}`,
      filename: `ledgerbridge-platform-reconciliation-${datePart(filters.from)}-${datePart(filters.to)}.csv`,
    };
  }

  return { listOrders, getReconciliation, exportReconciliation };
}

module.exports = { createPlatformService };

