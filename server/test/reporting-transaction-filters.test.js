const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const { Prisma } = require('@prisma/client');
const { createReportingService } = require('../src/services/reporting.service');
const { createReportingRouter } = require('../src/routes/reporting.routes');
const { errorHandler } = require('../src/middlewares/error-handler');
const { ACCESS_COOKIE_NAME } = require('../src/utils/cookies');

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const USER_A1 = 'aaaa1111-1111-4111-8111-111111111111';
const USER_A2 = 'aaaa2222-2222-4222-8222-222222222222';

function matchText(val, query) {
  return String(val || '').toLowerCase().includes(String(query || '').toLowerCase());
}

function matchDate(date, range) {
  if (!range) return true;
  if (range.gte && date < range.gte) return false;
  if (range.lte && date > range.lte) return false;
  return true;
}

function createMockPrisma() {
  const users = [
    { id: USER_A1, organizationId: ORG_A, name: 'Alice', email: 'alice@a.test', role: 'TEAM_MEMBER', status: 'ACTIVE' },
    { id: USER_A2, organizationId: ORG_A, name: 'Aaron', email: 'aaron@a.test', role: 'CUSTOMER_ADMIN', status: 'ACTIVE' },
  ];
  const orders = [
    { id: 'ord-a1', organizationId: ORG_A, createdById: USER_A1, orderNumber: 'ORD-ALPHA-1', notes: 'Steel', status: 'PENDING', totalAmount: new Prisma.Decimal('100.00'), currency: 'INR', createdAt: new Date('2026-12-01T10:00:00Z'), createdBy: { name: 'Alice', email: 'alice@a.test' } },
    { id: 'ord-a2', organizationId: ORG_A, createdById: USER_A2, orderNumber: 'ORD-ALPHA-2', notes: 'Copper', status: 'APPROVED', totalAmount: new Prisma.Decimal('200.00'), currency: 'INR', createdAt: new Date('2026-12-10T22:30:00Z'), createdBy: { name: 'Aaron', email: 'aaron@a.test' } },
    { id: 'ord-b1', organizationId: ORG_B, createdById: USER_A2, orderNumber: 'ORD-BETA-1', notes: 'Wood', status: 'PENDING', totalAmount: new Prisma.Decimal('300.00'), currency: 'INR', createdAt: new Date('2026-12-05T10:00:00Z'), createdBy: { name: 'Bob', email: 'bob@b.test' } },
  ];
  const invoices = [
    { id: 'inv-a1', organizationId: ORG_A, createdById: USER_A1, invoiceNumber: 'INV-ALPHA-1', status: 'DRAFT', totalAmount: new Prisma.Decimal('100.00'), currency: 'INR', createdAt: new Date('2026-12-02T10:00:00Z'), dueDate: null, order: { orderNumber: 'ORD-ALPHA-1' }, createdBy: { name: 'Alice', email: 'alice@a.test' } },
    { id: 'inv-a2', organizationId: ORG_A, createdById: USER_A2, invoiceNumber: 'INV-ALPHA-2', status: 'APPROVED', totalAmount: new Prisma.Decimal('200.00'), currency: 'INR', createdAt: new Date('2026-12-10T18:00:00Z'), dueDate: null, order: { orderNumber: 'ORD-ALPHA-2' }, createdBy: { name: 'Aaron', email: 'aaron@a.test' } },
  ];
  const payments = [
    { id: 'pay-a1', organizationId: ORG_A, recordedById: USER_A1, mode: 'UPI', reference: 'UTR-UPI-1', notes: 'Advance', amount: new Prisma.Decimal('50.00'), paidAt: new Date('2026-12-03T10:00:00Z'), invoice: { invoiceNumber: 'INV-ALPHA-1', currency: 'INR' }, recordedBy: { name: 'Alice', email: 'alice@a.test' } },
    { id: 'pay-a2', organizationId: ORG_A, recordedById: USER_A2, mode: 'NEFT', reference: 'UTR-NEFT-2', notes: 'Final', amount: new Prisma.Decimal('150.00'), paidAt: new Date('2026-12-10T23:00:00Z'), invoice: { invoiceNumber: 'INV-ALPHA-2', currency: 'INR' }, recordedBy: { name: 'Aaron', email: 'aaron@a.test' } },
  ];

  function matchesOr(orList, item, type) {
    if (!orList) return true;
    const q = orList[0]?.orderNumber?.contains || orList[0]?.invoiceNumber?.contains || orList[0]?.reference?.contains || '';
    if (type === 'ORDER') return matchText(item.orderNumber, q) || matchText(item.notes, q) || matchText(item.createdBy?.name, q) || matchText(item.createdBy?.email, q);
    if (type === 'INVOICE') return matchText(item.invoiceNumber, q) || matchText(item.order?.orderNumber, q) || matchText(item.createdBy?.name, q) || matchText(item.createdBy?.email, q);
    return matchText(item.reference, q) || matchText(item.notes, q) || matchText(item.invoice?.invoiceNumber, q) || matchText(item.recordedBy?.name, q) || matchText(item.recordedBy?.email, q);
  }

  return {
    organization: {
      findFirst: async ({ where }) => {
        if (where.id === ORG_A) return { id: ORG_A, name: 'Org A', slug: 'org-a', status: 'ACTIVE' };
        if (where.id === ORG_B) return { id: ORG_B, name: 'Org B', slug: 'org-b', status: 'ACTIVE' };
        return null;
      },
    },
    user: {
      findFirst: async ({ where }) => users.find((u) => u.id === where.id && u.organizationId === where.organizationId) || null,
    },
    order: {
      findMany: async ({ where }) => orders.filter((o) => (
        o.organizationId === where.organizationId
        && (!where.createdById || o.createdById === where.createdById)
        && (!where.status || o.status === where.status)
        && matchDate(o.createdAt, where.createdAt)
        && matchesOr(where.OR, o, 'ORDER')
      )),
    },
    invoice: {
      findMany: async ({ where }) => invoices.filter((i) => (
        i.organizationId === where.organizationId
        && (!where.createdById || i.createdById === where.createdById)
        && (!where.status || i.status === where.status)
        && matchDate(i.createdAt, where.createdAt)
        && matchesOr(where.OR, i, 'INVOICE')
      )),
    },
    payment: {
      findMany: async ({ where }) => payments.filter((p) => (
        p.organizationId === where.organizationId
        && (!where.recordedById || p.recordedById === where.recordedById)
        && (!where.mode || p.mode === where.mode)
        && matchDate(p.paidAt, where.paidAt)
        && matchesOr(where.OR, p, 'PAYMENT')
      )),
    },
  };
}

function buildTestServer() {
  const prisma = createMockPrisma();
  const reportingService = createReportingService({ prisma });
  const actors = {
    ca: { id: USER_A2, role: 'CUSTOMER_ADMIN', organizationId: ORG_A, organization: { id: ORG_A, name: 'Org A' }, permissions: [] },
    pa: { id: 'pa-1', role: 'PLATFORM_ADMIN', organizationId: null, permissions: [] },
  };
  const authService = {
    authenticateAccessToken: async (token) => ({ user: actors[token], sessionId: 'sess-1' }),
  };
  const app = express();
  app.use(cookieParser());
  app.use('/api/reports', createReportingRouter({ authService, reportingService }));
  app.use(errorHandler);
  return app;
}

async function withServer(app, fn) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = server.address().port;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('each filter on /api/reports/transactions and export.csv narrows the result set accurately', async () => {
  const app = buildTestServer();
  await withServer(app, async (baseUrl) => {
    const caHeaders = { Cookie: `${ACCESS_COOKIE_NAME}=ca` };
    const paHeaders = { Cookie: `${ACCESS_COOKIE_NAME}=pa` };

    // Unfiltered in Org A returns all 6 items (2 orders + 2 invoices + 2 payments)
    const allRes = await fetch(`${baseUrl}/api/reports/transactions`, { headers: caHeaders });
    const allData = (await allRes.json()).data;
    assert.equal(allData.results.length, 6);

    // Order status filter excludes unrelated invoices/payments and returns only matching orders
    const statusRes = await fetch(`${baseUrl}/api/reports/transactions?status=PENDING`, { headers: caHeaders });
    const statusData = (await statusRes.json()).data;
    assert.deepEqual(statusData.results.map((r) => r.id), ['ord-a1']);
    const statusCsv = await (await fetch(`${baseUrl}/api/reports/transactions/export.csv?status=PENDING`, { headers: caHeaders })).text();
    assert.equal(statusCsv.trim().split('\r\n').length, 2);
    assert.match(statusCsv, /ORD-ALPHA-1/);

    // Invoice status filter excludes orders/payments and returns only matching invoices
    const invRes = await fetch(`${baseUrl}/api/reports/transactions?invoiceStatus=APPROVED`, { headers: caHeaders });
    const invData = (await invRes.json()).data;
    assert.deepEqual(invData.results.map((r) => r.id), ['inv-a2']);

    // Payment mode filter excludes orders/invoices and returns only matching payments
    const modeRes = await fetch(`${baseUrl}/api/reports/transactions?mode=UPI`, { headers: caHeaders });
    const modeData = (await modeRes.json()).data;
    assert.deepEqual(modeData.results.map((r) => r.id), ['pay-a1']);

    // Date range covers entire `to` day (2026-12-10T22:30Z and 23:00Z included)
    const dateRes = await fetch(`${baseUrl}/api/reports/transactions?from=2026-12-10&to=2026-12-10`, { headers: caHeaders });
    const dateData = (await dateRes.json()).data;
    assert.deepEqual(dateData.results.map((r) => r.id).sort(), ['inv-a2', 'ord-a2', 'pay-a2']);

    // Text search `q` narrows across datasets
    const qRes = await fetch(`${baseUrl}/api/reports/transactions?q=UTR-NEFT-2`, { headers: caHeaders });
    const qData = (await qRes.json()).data;
    assert.deepEqual(qData.results.map((r) => r.id), ['pay-a2']);

    // User filter narrows across datasets
    const userRes = await fetch(`${baseUrl}/api/reports/transactions?userId=${USER_A1}`, { headers: caHeaders });
    const userData = (await userRes.json()).data;
    assert.deepEqual(userData.results.map((r) => r.id).sort(), ['inv-a1', 'ord-a1', 'pay-a1']);

    // Organization filter for Platform Admin switches tenant dataset
    const orgBRes = await fetch(`${baseUrl}/api/reports/transactions?organizationId=${ORG_B}`, { headers: paHeaders });
    const orgBData = (await orgBRes.json()).data;
    assert.deepEqual(orgBData.results.map((r) => r.id), ['ord-b1']);
  });
});

