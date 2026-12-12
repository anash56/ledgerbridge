const { Prisma } = require('@prisma/client');
const { HttpError } = require('../utils/http-error');

function createReportingService({ prisma }) {
  function assertActor(actor) {
    if (!actor || !['PLATFORM_ADMIN', 'CUSTOMER_ADMIN', 'TEAM_MEMBER'].includes(actor.role)) {
      throw new HttpError(403, 'You are not allowed to view reporting data.', 'FORBIDDEN');
    }
    if (actor.role !== 'PLATFORM_ADMIN' && !actor.organizationId) {
      throw new HttpError(403, 'An organization is required.', 'ORGANIZATION_REQUIRED');
    }
  }

  async function resolveScope(actor, requestedOrganizationId) {
    assertActor(actor);
    if (actor.role === 'PLATFORM_ADMIN') {
      if (!requestedOrganizationId) {
        throw new HttpError(400, 'Platform Admin must provide an organizationId for organization-level reports.', 'ORGANIZATION_REQUIRED');
      }
      const organization = await prisma.organization.findFirst({
        where: { id: requestedOrganizationId },
        select: { id: true, name: true, slug: true, status: true },
      });
      if (!organization) throw new HttpError(404, 'Organization not found.', 'ORGANIZATION_NOT_FOUND');
      return organization;
    }
    if (requestedOrganizationId && requestedOrganizationId !== actor.organizationId) {
      throw new HttpError(404, 'Organization not found.', 'ORGANIZATION_NOT_FOUND');
    }
    return { id: actor.organizationId, name: actor.organization?.name || null };
  }

  function dateWhere(from, to, field = 'createdAt') {
    if (!from && !to) return undefined;
    const range = {};
    if (from) range.gte = from;
    if (to) {
      const end = new Date(to);
      end.setUTCHours(23, 59, 59, 999);
      range.lte = end;
    }
    return { [field]: range };
  }

  async function getDashboard(actor, filters) {
    const organization = await resolveScope(actor, filters.organizationId);
    const organizationId = organization.id;
    const orderWhere = { organizationId, ...(dateWhere(filters.from, filters.to) || {}) };
    const invoiceWhere = { organizationId, ...(dateWhere(filters.from, filters.to) || {}) };
    const paymentWhere = { organizationId, ...(dateWhere(filters.from, filters.to, 'paidAt') || {}) };

    const [orderGroups, invoiceGroups, paymentAggregate, recentOrders, recentPayments, memberCount] = await Promise.all([
      prisma.order.groupBy({ by: ['status'], where: orderWhere, _count: { _all: true }, _sum: { totalAmount: true } }),
      prisma.invoice.groupBy({ by: ['status'], where: invoiceWhere, _count: { _all: true }, _sum: { totalAmount: true } }),
      prisma.payment.aggregate({ where: paymentWhere, _sum: { amount: true }, _count: { _all: true } }),
      prisma.order.findMany({ where: orderWhere, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 5, select: { id: true, orderNumber: true, status: true, totalAmount: true, currency: true, createdAt: true, createdBy: { select: { name: true, email: true } } } }),
      prisma.payment.findMany({ where: paymentWhere, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], take: 5, select: { id: true, mode: true, reference: true, amount: true, paidAt: true, invoice: { select: { invoiceNumber: true, currency: true } }, recordedBy: { select: { name: true, email: true } } } }),
      prisma.user.count({ where: { organizationId, role: 'TEAM_MEMBER', status: 'ACTIVE' } }),
    ]);

    const orders = { total: 0, pending: 0, approved: 0, rejected: 0, invoiced: 0, cancelled: 0, value: '0' };
    for (const row of orderGroups) {
      orders.total += row._count._all;
      orders[row.status.toLowerCase()] = row._count._all;
      orders.value = new Prisma.Decimal(orders.value).plus(row._sum.totalAmount || 0).toString();
    }
    const invoices = { total: 0, draft: 0, approved: 0, void: 0, value: '0' };
    for (const row of invoiceGroups) {
      invoices.total += row._count._all;
      invoices[row.status.toLowerCase()] = row._count._all;
      invoices.value = new Prisma.Decimal(invoices.value).plus(row._sum.totalAmount || 0).toString();
    }
    const totalPaid = paymentAggregate._sum.amount || new Prisma.Decimal(0);

    return {
      organization,
      period: { from: filters.from || null, to: filters.to || null },
      summary: {
        orders,
        invoices,
        payments: { count: paymentAggregate._count._all, total: totalPaid.toString(), currency: 'INR' },
        activeTeamMembers: memberCount,
      },
      recentOrders: recentOrders.map((item) => ({ ...item, totalAmount: item.totalAmount.toString() })),
      recentPayments: recentPayments.map((item) => ({ ...item, amount: item.amount.toString() })),
    };
  }

  async function searchTransactions(actor, filters) {
    const organization = await resolveScope(actor, filters.organizationId);
    const organizationId = organization.id;
    const term = filters.q?.trim();
    const contains = term ? { contains: term, mode: 'insensitive' } : undefined;
    const orderWhere = { organizationId, ...(filters.status ? { status: filters.status } : {}), ...(dateWhere(filters.from, filters.to) || {}), ...(contains ? { OR: [{ orderNumber: contains }, { notes: contains }, { createdBy: { name: contains } }, { createdBy: { email: contains } }] } : {}) };
    const invoiceWhere = { organizationId, ...(filters.invoiceStatus ? { status: filters.invoiceStatus } : {}), ...(dateWhere(filters.from, filters.to) || {}), ...(contains ? { OR: [{ invoiceNumber: contains }, { order: { orderNumber: contains } }, { createdBy: { name: contains } }, { createdBy: { email: contains } }] } : {}) };
    const paymentWhere = { organizationId, ...(filters.mode ? { mode: filters.mode } : {}), ...(dateWhere(filters.from, filters.to, 'paidAt') || {}), ...(contains ? { OR: [{ reference: contains }, { notes: contains }, { invoice: { invoiceNumber: contains } }, { recordedBy: { name: contains } }, { recordedBy: { email: contains } }] } : {}) };

    const [orders, invoices, payments] = await Promise.all([
      prisma.order.findMany({ where: orderWhere, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: filters.limit, select: { id: true, orderNumber: true, status: true, totalAmount: true, currency: true, createdAt: true, createdBy: { select: { name: true, email: true } } } }),
      prisma.invoice.findMany({ where: invoiceWhere, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: filters.limit, select: { id: true, invoiceNumber: true, status: true, totalAmount: true, currency: true, createdAt: true, dueDate: true, order: { select: { orderNumber: true } } } }),
      prisma.payment.findMany({ where: paymentWhere, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], take: filters.limit, select: { id: true, mode: true, reference: true, amount: true, paidAt: true, invoice: { select: { invoiceNumber: true, currency: true } }, recordedBy: { select: { name: true, email: true } } } }),
    ]);

    const results = [
      ...orders.map((x) => ({ type: 'ORDER', id: x.id, number: x.orderNumber, status: x.status, amount: x.totalAmount.toString(), currency: x.currency, date: x.createdAt, party: x.createdBy.name, email: x.createdBy.email })),
      ...invoices.map((x) => ({ type: 'INVOICE', id: x.id, number: x.invoiceNumber, status: x.status, amount: x.totalAmount.toString(), currency: x.currency, date: x.createdAt, dueDate: x.dueDate, relatedOrder: x.order.orderNumber })),
      ...payments.map((x) => ({ type: 'PAYMENT', id: x.id, number: x.reference || x.id, status: 'RECORDED', amount: x.amount.toString(), currency: x.invoice.currency, date: x.paidAt, mode: x.mode, invoiceNumber: x.invoice.invoiceNumber, party: x.recordedBy.name, email: x.recordedBy.email })),
    ].sort((a, b) => new Date(b.date) - new Date(a.date) || a.id.localeCompare(b.id));

    return { organization, results: results.slice(0, filters.limit), returned: Math.min(results.length, filters.limit), limit: filters.limit };
  }

  async function exportTransactions(actor, filters) {
    const { organization, results } = await searchTransactions(actor, { ...filters, limit: filters.limit });
    const columns = ['type', 'id', 'number', 'status', 'amount', 'currency', 'date', 'party', 'email', 'mode', 'invoiceNumber', 'relatedOrder', 'dueDate'];
    const escape = (value) => {
      if (value === null || value === undefined) return '';
      const raw = value instanceof Date ? value.toISOString() : String(value);
      // CSV formula-injection protection for spreadsheet applications.
      const safe = /^[\s]*[=+@\-]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [columns.join(','), ...results.map((row) => columns.map((key) => escape(row[key])).join(','))].join('\r\n');
    return { csv, filename: `ledgerbridge-${organization.id}-transactions.csv` };
  }

  async function getAnalytics(actor, filters) {
    const organization = await resolveScope(actor, filters.organizationId);
    const from = filters.from || new Date(Date.now() - 29 * 24 * 60 * 60 * 1000);
    const to = filters.to ? new Date(filters.to) : new Date();
    if (filters.to) to.setUTCHours(23, 59, 59, 999);
    const organizationId = organization.id;

    const [orderTrend, invoiceTrend, collectionTrend, orderGroups, invoiceGroups, paymentModes] = await Promise.all([
      prisma.$queryRaw(Prisma.sql`SELECT date_trunc('day', "created_at")::date AS day, COUNT(*)::int AS count, COALESCE(SUM("total_amount"), 0)::text AS value FROM "orders" WHERE "organization_id" = ${organizationId}::uuid AND "created_at" >= ${from} AND "created_at" <= ${to} GROUP BY 1 ORDER BY 1`),
      prisma.$queryRaw(Prisma.sql`SELECT date_trunc('day', "created_at")::date AS day, COUNT(*)::int AS count, COALESCE(SUM("total_amount"), 0)::text AS value FROM "invoices" WHERE "organization_id" = ${organizationId}::uuid AND "created_at" >= ${from} AND "created_at" <= ${to} GROUP BY 1 ORDER BY 1`),
      prisma.$queryRaw(Prisma.sql`SELECT date_trunc('day', "paid_at")::date AS day, COUNT(*)::int AS count, COALESCE(SUM("amount"), 0)::text AS value FROM "payments" WHERE "organization_id" = ${organizationId}::uuid AND "paid_at" >= ${from} AND "paid_at" <= ${to} GROUP BY 1 ORDER BY 1`),
      prisma.order.groupBy({ by: ['status'], where: { organizationId, createdAt: { gte: from, lte: to } }, _count: { _all: true }, _sum: { totalAmount: true } }),
      prisma.invoice.groupBy({ by: ['status'], where: { organizationId, createdAt: { gte: from, lte: to } }, _count: { _all: true }, _sum: { totalAmount: true } }),
      prisma.payment.groupBy({ by: ['mode'], where: { organizationId, paidAt: { gte: from, lte: to } }, _count: { _all: true }, _sum: { amount: true } }),
    ]);

    return {
      organization,
      period: { from: from.toISOString(), to: to.toISOString() },
      trends: {
        orders: orderTrend.map((row) => ({ date: row.day, count: row.count, value: row.value })),
        invoices: invoiceTrend.map((row) => ({ date: row.day, count: row.count, value: row.value })),
        collections: collectionTrend.map((row) => ({ date: row.day, count: row.count, value: row.value })),
      },
      distributions: {
        orders: orderGroups.map((row) => ({ status: row.status, count: row._count._all, value: (row._sum.totalAmount || 0).toString() })),
        invoices: invoiceGroups.map((row) => ({ status: row.status, count: row._count._all, value: (row._sum.totalAmount || 0).toString() })),
        paymentModes: paymentModes.map((row) => ({ mode: row.mode, count: row._count._all, value: (row._sum.amount || 0).toString() })),
      },
    };
  }

  return { getDashboard, getAnalytics, searchTransactions, exportTransactions };
}

module.exports = { createReportingService };
