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
const USER_B1 = 'bbbb1111-1111-4111-8111-111111111111';

function createMockPrisma() {
  const users = [
    { id: USER_A1, organizationId: ORG_A, name: 'Alice', email: 'alice@a.test', role: 'TEAM_MEMBER', status: 'ACTIVE' },
    { id: USER_A2, organizationId: ORG_A, name: 'Aaron', email: 'aaron@a.test', role: 'CUSTOMER_ADMIN', status: 'ACTIVE' },
    { id: USER_B1, organizationId: ORG_B, name: 'Bob', email: 'bob@b.test', role: 'CUSTOMER_ADMIN', status: 'ACTIVE' },
  ];
  const orders = [
    { id: 'ord-1', organizationId: ORG_A, createdById: USER_A1, orderNumber: 'ORD-1', status: 'PENDING', totalAmount: new Prisma.Decimal('100.00'), currency: 'INR', createdAt: new Date('2026-12-01T10:00:00Z'), createdBy: { name: 'Alice', email: 'alice@a.test' } },
    { id: 'ord-2', organizationId: ORG_A, createdById: USER_A2, orderNumber: 'ORD-2', status: 'APPROVED', totalAmount: new Prisma.Decimal('200.00'), currency: 'INR', createdAt: new Date('2026-12-02T10:00:00Z'), createdBy: { name: 'Aaron', email: 'aaron@a.test' } },
  ];
  const invoices = [
    { id: 'inv-1', organizationId: ORG_A, createdById: USER_A1, invoiceNumber: 'INV-1', status: 'APPROVED', totalAmount: new Prisma.Decimal('100.00'), currency: 'INR', createdAt: new Date('2026-12-03T10:00:00Z'), dueDate: null, order: { orderNumber: 'ORD-1' }, createdBy: { name: 'Alice', email: 'alice@a.test' } },
    { id: 'inv-2', organizationId: ORG_A, createdById: USER_A2, invoiceNumber: 'INV-2', status: 'DRAFT', totalAmount: new Prisma.Decimal('200.00'), currency: 'INR', createdAt: new Date('2026-12-04T10:00:00Z'), dueDate: null, order: { orderNumber: 'ORD-2' }, createdBy: { name: 'Aaron', email: 'aaron@a.test' } },
  ];
  const payments = [
    { id: 'pay-1', organizationId: ORG_A, recordedById: USER_A1, mode: 'UPI', reference: 'UTR1', amount: new Prisma.Decimal('50.00'), paidAt: new Date('2026-12-05T10:00:00Z'), invoice: { invoiceNumber: 'INV-1', currency: 'INR' }, recordedBy: { name: 'Alice', email: 'alice@a.test' } },
    { id: 'pay-2', organizationId: ORG_A, recordedById: USER_A2, mode: 'NEFT', reference: 'UTR2', amount: new Prisma.Decimal('150.00'), paidAt: new Date('2026-12-06T10:00:00Z'), invoice: { invoiceNumber: 'INV-2', currency: 'INR' }, recordedBy: { name: 'Aaron', email: 'aaron@a.test' } },
  ];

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
      findMany: async ({ where }) => users.filter((u) => u.organizationId === where.organizationId),
    },
    order: {
      findMany: async ({ where }) => orders.filter((o) => o.organizationId === where.organizationId && (!where.createdById || o.createdById === where.createdById)),
    },
    invoice: {
      findMany: async ({ where }) => invoices.filter((i) => i.organizationId === where.organizationId && (!where.createdById || i.createdById === where.createdById)),
    },
    payment: {
      findMany: async ({ where }) => payments.filter((p) => p.organizationId === where.organizationId && (!where.recordedById || p.recordedById === where.recordedById)),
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

test('userId filter restricts orders, invoices, payments, and CSV export to the selected user', async () => {
  const app = buildTestServer();
  await withServer(app, async (baseUrl) => {
    const headers = { Cookie: `${ACCESS_COOKIE_NAME}=ca` };

    const txRes = await fetch(`${baseUrl}/api/reports/transactions?userId=${USER_A1}`, { headers });
    assert.equal(txRes.status, 200);
    const tx = (await txRes.json()).data;
    assert.equal(tx.results.length, 3);
    assert.deepEqual(tx.results.map((r) => r.id).sort(), ['inv-1', 'ord-1', 'pay-1']);

    const csvRes = await fetch(`${baseUrl}/api/reports/transactions/export.csv?userId=${USER_A1}`, { headers });
    assert.equal(csvRes.status, 200);
    const csv = await csvRes.text();
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 4);
    assert.ok(lines.slice(1).every((line) => line.includes('Alice')));
  });
});

test('Customer Admin cannot filter by a user from another organization', async () => {
  const app = buildTestServer();
  await withServer(app, async (baseUrl) => {
    const headers = { Cookie: `${ACCESS_COOKIE_NAME}=ca` };
    const res = await fetch(`${baseUrl}/api/reports/transactions?userId=${USER_B1}`, { headers });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'INVALID_USER_FILTER');
  });
});

test('Platform Admin can combine organizationId and userId and list org users', async () => {
  const app = buildTestServer();
  await withServer(app, async (baseUrl) => {
    const headers = { Cookie: `${ACCESS_COOKIE_NAME}=pa` };

    const usersRes = await fetch(`${baseUrl}/api/reports/users?organizationId=${ORG_A}`, { headers });
    assert.equal(usersRes.status, 200);
    const usersData = (await usersRes.json()).data;
    assert.equal(usersData.users.length, 2);

    const txRes = await fetch(`${baseUrl}/api/reports/transactions?organizationId=${ORG_A}&userId=${USER_A2}`, { headers });
    assert.equal(txRes.status, 200);
    const tx = (await txRes.json()).data;
    assert.deepEqual(tx.results.map((r) => r.id).sort(), ['inv-2', 'ord-2', 'pay-2']);
  });
});

