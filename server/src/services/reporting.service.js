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

  function sumCurrencyGroups(groups) {
    const totals = new Map();
    for (const row of groups) {
      const current = totals.get(row.currency) || new Prisma.Decimal(0);
      totals.set(row.currency, current.plus(row.total || 0));
    }
    return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, total]) => ({ currency, total: total.toString() }));
  }

  async function getPaymentTotalsByCurrency({ organizationId, from, to }) {
    const clauses = [];
    if (organizationId) clauses.push(Prisma.sql`p."organization_id" = ${organizationId}::uuid`);
    if (from) clauses.push(Prisma.sql`p."paid_at" >= ${from}`);
    if (to) {
      const end = new Date(to);
      end.setUTCHours(23, 59, 59, 999);
      clauses.push(Prisma.sql`p."paid_at" <= ${end}`);
    }
    const whereSql = clauses.length ? Prisma.sql`WHERE ${Prisma.join(clauses, ' AND ')}` : Prisma.empty;
    return prisma.$queryRaw(Prisma.sql`
      SELECT i."currency" AS currency,
             COUNT(p."id")::int AS count,
             COALESCE(SUM(p."amount"), 0)::text AS total
      FROM "payments" p
      INNER JOIN "invoices" i ON i."id" = p."invoice_id" AND i."organization_id" = p."organization_id"
      ${whereSql}
      GROUP BY i."currency"
      ORDER BY i."currency"
    `);
  }

  function summarizeStatusGroups(groups, statuses) {
    const summary = { total: 0, valueByCurrency: [] };
    for (const status of statuses) summary[status.toLowerCase()] = 0;
    for (const row of groups) {
      summary.total += row._count._all;
      summary[row.status.toLowerCase()] += row._count._all;
    }
    summary.valueByCurrency = sumCurrencyGroups(groups.map((row) => ({ currency: row.currency, total: row._sum.totalAmount || 0 })));
    // Keep the legacy scalar only when it is mathematically meaningful.
    summary.value = summary.valueByCurrency.length === 1 ? summary.valueByCurrency[0].total : null;
    return summary;
  }

  async function getPlatformDashboard(filters) {
    const orderWhere = { ...(dateWhere(filters.from, filters.to) || {}) };
    const invoiceWhere = { ...(dateWhere(filters.from, filters.to) || {}) };
    const paymentTotalsPromise = getPaymentTotalsByCurrency({ from: filters.from, to: filters.to });
    const [organizationGroups, orderGroups, invoiceGroups, paymentTotals, recentOrders, recentPayments, memberCount] = await Promise.all([
      prisma.organization.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.order.groupBy({ by: ['status', 'currency'], where: orderWhere, _count: { _all: true }, _sum: { totalAmount: true } }),
      prisma.invoice.groupBy({ by: ['status', 'currency'], where: invoiceWhere, _count: { _all: true }, _sum: { totalAmount: true } }),
      paymentTotalsPromise,
      prisma.order.findMany({ where: orderWhere, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 5, select: { id: true, orderNumber: true, status: true, totalAmount: true, currency: true, createdAt: true, createdBy: { select: { name: true, email: true } }, organization: { select: { id: true, name: true } } } }),
      prisma.payment.findMany({ where: dateWhere(filters.from, filters.to, 'paidAt') || {}, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], take: 5, select: { id: true, mode: true, reference: true, amount: true, paidAt: true, invoice: { select: { invoiceNumber: true, currency: true } }, recordedBy: { select: { name: true, email: true } }, organization: { select: { id: true, name: true } } } }),
      prisma.user.count({ where: { role: 'TEAM_MEMBER', status: 'ACTIVE' } }),
    ]);

    const organizations = { total: 0, active: 0, suspended: 0, archived: 0 };
    for (const row of organizationGroups) {
      organizations.total += row._count._all;
      organizations[row.status.toLowerCase()] = row._count._all;
    }
    const orders = summarizeStatusGroups(orderGroups, ['PENDING', 'APPROVED', 'REJECTED', 'INVOICED', 'CANCELLED']);
    const invoices = summarizeStatusGroups(invoiceGroups, ['DRAFT', 'APPROVED', 'VOID']);
    const paymentCount = paymentTotals.reduce((sum, row) => sum + row.count, 0);
    const paymentTotalsByCurrency = paymentTotals.map((row) => ({ currency: row.currency, total: String(row.total) }));

    return {
      scope: 'PLATFORM',
      organization: null,
      period: { from: filters.from || null, to: filters.to || null },
      summary: {
        organizations,
        orders,
        invoices,
        payments: {
          count: paymentCount,
          totalByCurrency: paymentTotalsByCurrency,
          total: paymentTotalsByCurrency.length === 1 ? paymentTotalsByCurrency[0].total : null,
          currency: paymentTotalsByCurrency.length === 1 ? paymentTotalsByCurrency[0].currency : null,
        },
        activeTeamMembers: memberCount,
      },
      recentOrders: recentOrders.map((item) => ({ ...item, totalAmount: item.totalAmount.toString() })),
      recentPayments: recentPayments.map((item) => ({ ...item, amount: item.amount.toString() })),
    };
  }

  // Dataset-level permission policy:
  // Customer Admin and Platform Admin have full access to all reporting datasets.
  // Team Members only receive datasets for which they hold the corresponding *_VIEW permission
  // (ORDER_VIEW, INVOICE_VIEW, PAYMENT_VIEW). If a Team Member lacks a permission, that dataset
  // is not queried and is returned empty/zeroed (rather than failing the whole endpoint with 403),
  // so partial-permission Team Members and the landing dashboard continue to work safely.
  function getDatasetPermissions(actor) {
    if (actor.role === 'PLATFORM_ADMIN' || actor.role === 'CUSTOMER_ADMIN') {
      return { orders: true, invoices: true, payments: true };
    }
    const permissions = new Set(actor.permissions || []);
    return {
      orders: permissions.has('ORDER_VIEW'),
      invoices: permissions.has('INVOICE_VIEW'),
      payments: permissions.has('PAYMENT_VIEW'),
    };
  }

  function emptyOrderSummary() {
    return summarizeStatusGroups([], ['PENDING', 'APPROVED', 'REJECTED', 'INVOICED', 'CANCELLED']);
  }

  function emptyInvoiceSummary() {
    return summarizeStatusGroups([], ['DRAFT', 'APPROVED', 'VOID']);
  }

  function emptyPaymentSummary() {
    return { count: 0, totalByCurrency: [], total: null, currency: null };
  }

  async function getDashboard(actor, filters) {
    assertActor(actor);
    if (actor.role === 'PLATFORM_ADMIN' && !filters.organizationId) return getPlatformDashboard(filters);

    const canView = getDatasetPermissions(actor);
    const organization = await resolveScope(actor, filters.organizationId);
    const organizationId = organization.id;
    const orderWhere = { organizationId, ...(dateWhere(filters.from, filters.to) || {}) };
    const invoiceWhere = { organizationId, ...(dateWhere(filters.from, filters.to) || {}) };
    const paymentWhere = { organizationId, ...(dateWhere(filters.from, filters.to, 'paidAt') || {}) };
    const hasAnyViewPermission = canView.orders || canView.invoices || canView.payments;

    const [orderGroups, invoiceGroups, paymentTotals, recentOrders, recentPayments, memberCount] = await Promise.all([
      canView.orders
        ? prisma.order.groupBy({ by: ['status', 'currency'], where: orderWhere, _count: { _all: true }, _sum: { totalAmount: true } })
        : Promise.resolve([]),
      canView.invoices
        ? prisma.invoice.groupBy({ by: ['status', 'currency'], where: invoiceWhere, _count: { _all: true }, _sum: { totalAmount: true } })
        : Promise.resolve([]),
      canView.payments
        ? getPaymentTotalsByCurrency({ organizationId, from: filters.from, to: filters.to })
        : Promise.resolve([]),
      canView.orders
        ? prisma.order.findMany({ where: orderWhere, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 5, select: { id: true, orderNumber: true, status: true, totalAmount: true, currency: true, createdAt: true, createdBy: { select: { name: true, email: true } } } })
        : Promise.resolve([]),
      canView.payments
        ? prisma.payment.findMany({ where: paymentWhere, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], take: 5, select: { id: true, mode: true, reference: true, amount: true, paidAt: true, invoice: { select: { invoiceNumber: true, currency: true } }, recordedBy: { select: { name: true, email: true } } } })
        : Promise.resolve([]),
      hasAnyViewPermission
        ? prisma.user.count({ where: { organizationId, role: 'TEAM_MEMBER', status: 'ACTIVE' } })
        : Promise.resolve(0),
    ]);

    const orders = canView.orders
      ? summarizeStatusGroups(orderGroups, ['PENDING', 'APPROVED', 'REJECTED', 'INVOICED', 'CANCELLED'])
      : emptyOrderSummary();
    const invoices = canView.invoices
      ? summarizeStatusGroups(invoiceGroups, ['DRAFT', 'APPROVED', 'VOID'])
      : emptyInvoiceSummary();
    const paymentCount = paymentTotals.reduce((sum, row) => sum + row.count, 0);
    const paymentTotalsByCurrency = paymentTotals.map((row) => ({ currency: row.currency, total: String(row.total) }));
    const payments = canView.payments
      ? {
        count: paymentCount,
        totalByCurrency: paymentTotalsByCurrency,
        total: paymentTotalsByCurrency.length === 1 ? paymentTotalsByCurrency[0].total : null,
        currency: paymentTotalsByCurrency.length === 1 ? paymentTotalsByCurrency[0].currency : null,
      }
      : emptyPaymentSummary();

    return {
      scope: 'ORGANIZATION',
      organization,
      period: { from: filters.from || null, to: filters.to || null },
      summary: {
        orders,
        invoices,
        payments,
        activeTeamMembers: memberCount,
      },
      recentOrders: recentOrders.map((item) => ({ ...item, totalAmount: item.totalAmount.toString() })),
      recentPayments: recentPayments.map((item) => ({ ...item, amount: item.amount.toString() })),
    };
  }

  async function resolveUserInOrganization(organizationId, userId) {
    if (!userId) return null;
    const user = await prisma.user.findFirst({
      where: { id: userId, organizationId },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!user) {
      throw new HttpError(400, 'Selected user does not belong to this organization.', 'INVALID_USER_FILTER');
    }
    return user;
  }

  async function listOrganizationUsers(actor, filters = {}) {
    const organization = await resolveScope(actor, filters.organizationId);
    const canView = getDatasetPermissions(actor);
    if (!canView.orders && !canView.invoices && !canView.payments) {
      return { organization, users: [] };
    }
    const users = await prisma.user.findMany({
      where: { organizationId: organization.id },
      orderBy: [{ name: 'asc' }, { email: 'asc' }],
      select: { id: true, name: true, email: true, role: true, status: true },
    });
    return { organization, users };
  }

  async function searchTransactions(actor, filters) {
    const organization = await resolveScope(actor, filters.organizationId);
    const canView = getDatasetPermissions(actor);
    const organizationId = organization.id;
    await resolveUserInOrganization(organizationId, filters.userId);
    const term = filters.q?.trim();
    const contains = term ? { contains: term, mode: 'insensitive' } : undefined;
    const hasDatasetFilter = Boolean(filters.status || filters.invoiceStatus || filters.mode);
    const includeOrders = canView.orders && (!hasDatasetFilter || Boolean(filters.status));
    const includeInvoices = canView.invoices && (!hasDatasetFilter || Boolean(filters.invoiceStatus));
    const includePayments = canView.payments && (!hasDatasetFilter || Boolean(filters.mode));

    const orderWhere = { organizationId, ...(filters.userId ? { createdById: filters.userId } : {}), ...(filters.status ? { status: filters.status } : {}), ...(dateWhere(filters.from, filters.to) || {}), ...(contains ? { OR: [{ orderNumber: contains }, { notes: contains }, { createdBy: { name: contains } }, { createdBy: { email: contains } }] } : {}) };
    const invoiceWhere = { organizationId, ...(filters.userId ? { createdById: filters.userId } : {}), ...(filters.invoiceStatus ? { status: filters.invoiceStatus } : {}), ...(dateWhere(filters.from, filters.to) || {}), ...(contains ? { OR: [{ invoiceNumber: contains }, { order: { orderNumber: contains } }, { createdBy: { name: contains } }, { createdBy: { email: contains } }] } : {}) };
    const paymentWhere = { organizationId, ...(filters.userId ? { recordedById: filters.userId } : {}), ...(filters.mode ? { mode: filters.mode } : {}), ...(dateWhere(filters.from, filters.to, 'paidAt') || {}), ...(contains ? { OR: [{ reference: contains }, { notes: contains }, { invoice: { invoiceNumber: contains } }, { recordedBy: { name: contains } }, { recordedBy: { email: contains } }] } : {}) };

    const [orders, invoices, payments] = await Promise.all([
      includeOrders
        ? prisma.order.findMany({ where: orderWhere, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: filters.limit, select: { id: true, orderNumber: true, status: true, totalAmount: true, currency: true, createdAt: true, createdBy: { select: { name: true, email: true } } } })
        : Promise.resolve([]),
      includeInvoices
        ? prisma.invoice.findMany({ where: invoiceWhere, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: filters.limit, select: { id: true, invoiceNumber: true, status: true, totalAmount: true, currency: true, createdAt: true, dueDate: true, order: { select: { orderNumber: true } }, createdBy: { select: { name: true, email: true } } } })
        : Promise.resolve([]),
      includePayments
        ? prisma.payment.findMany({ where: paymentWhere, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], take: filters.limit, select: { id: true, mode: true, reference: true, amount: true, paidAt: true, invoice: { select: { invoiceNumber: true, currency: true } }, recordedBy: { select: { name: true, email: true } } } })
        : Promise.resolve([]),
    ]);

    const results = [
      ...orders.map((x) => ({ type: 'ORDER', id: x.id, number: x.orderNumber, status: x.status, amount: x.totalAmount.toString(), currency: x.currency, date: x.createdAt, party: x.createdBy.name, email: x.createdBy.email })),
      ...invoices.map((x) => ({ type: 'INVOICE', id: x.id, number: x.invoiceNumber, status: x.status, amount: x.totalAmount.toString(), currency: x.currency, date: x.createdAt, dueDate: x.dueDate, relatedOrder: x.order.orderNumber, party: x.createdBy?.name || null, email: x.createdBy?.email || null })),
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
      const safe = /^[\s]*[=+@\-]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [columns.join(','), ...results.map((row) => columns.map((key) => escape(row[key])).join(','))].join('\r\n');
    return { csv, filename: `ledgerbridge-${organization.id}-transactions.csv` };
  }

  async function getAnalytics(actor, filters) {
    const organization = await resolveScope(actor, filters.organizationId);
    const canView = getDatasetPermissions(actor);
    const from = filters.from || new Date(Date.now() - 29 * 24 * 60 * 60 * 1000);
    const to = filters.to ? new Date(filters.to) : new Date();
    if (filters.to) to.setUTCHours(23, 59, 59, 999);
    const organizationId = organization.id;

    const [orderTrend, invoiceTrend, collectionTrend, orderGroups, invoiceGroups, paymentModes] = await Promise.all([
      canView.orders
        ? prisma.$queryRaw(Prisma.sql`SELECT date_trunc('day', "created_at")::date AS day, COUNT(*)::int AS count, COALESCE(SUM("total_amount"), 0)::text AS value FROM "orders" WHERE "organization_id" = ${organizationId}::uuid AND "created_at" >= ${from} AND "created_at" <= ${to} GROUP BY 1 ORDER BY 1`)
        : Promise.resolve([]),
      canView.invoices
        ? prisma.$queryRaw(Prisma.sql`SELECT date_trunc('day', "created_at")::date AS day, COUNT(*)::int AS count, COALESCE(SUM("total_amount"), 0)::text AS value FROM "invoices" WHERE "organization_id" = ${organizationId}::uuid AND "created_at" >= ${from} AND "created_at" <= ${to} GROUP BY 1 ORDER BY 1`)
        : Promise.resolve([]),
      canView.payments
        ? prisma.$queryRaw(Prisma.sql`SELECT date_trunc('day', "paid_at")::date AS day, COUNT(*)::int AS count, COALESCE(SUM("amount"), 0)::text AS value FROM "payments" WHERE "organization_id" = ${organizationId}::uuid AND "paid_at" >= ${from} AND "paid_at" <= ${to} GROUP BY 1 ORDER BY 1`)
        : Promise.resolve([]),
      canView.orders
        ? prisma.order.groupBy({ by: ['status'], where: { organizationId, createdAt: { gte: from, lte: to } }, _count: { _all: true }, _sum: { totalAmount: true } })
        : Promise.resolve([]),
      canView.invoices
        ? prisma.invoice.groupBy({ by: ['status'], where: { organizationId, createdAt: { gte: from, lte: to } }, _count: { _all: true }, _sum: { totalAmount: true } })
        : Promise.resolve([]),
      canView.payments
        ? prisma.payment.groupBy({ by: ['mode'], where: { organizationId, paidAt: { gte: from, lte: to } }, _count: { _all: true }, _sum: { amount: true } })
        : Promise.resolve([]),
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

  return { getDashboard, getAnalytics, searchTransactions, exportTransactions, listOrganizationUsers };
}

module.exports = { createReportingService };
