const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const { Prisma } = require('@prisma/client');
const { createReportingService } = require('../src/services/reporting.service');
const { createReportingRouter } = require('../src/routes/reporting.routes');
const { errorHandler } = require('../src/middlewares/error-handler');
const { ACCESS_COOKIE_NAME } = require('../src/utils/cookies');

const ORG_ID = '11111111-1111-4111-8111-111111111111';

function createMockPrisma() {
  const calls = [];
  return {
    calls,
    organization: {
      findFirst: async () => ({ id: ORG_ID, name: 'Acme Corp', slug: 'acme', status: 'ACTIVE' }),
    },
    order: {
      groupBy: async () => {
        calls.push('order.groupBy');
        return [{ status: 'PENDING', currency: 'INR', _count: { _all: 2 }, _sum: { totalAmount: new Prisma.Decimal('500.00') } }];
      },
      findMany: async () => {
        calls.push('order.findMany');
        return [{
          id: '22222222-2222-4222-8222-222222222222',
          orderNumber: 'ORD-2026-000001',
          status: 'PENDING',
          totalAmount: new Prisma.Decimal('250.00'),
          currency: 'INR',
          createdAt: new Date('2026-12-01T10:00:00Z'),
          createdBy: { name: 'Order Creator', email: 'creator@acme.test' },
        }];
      },
    },
    invoice: {
      groupBy: async () => {
        calls.push('invoice.groupBy');
        return [{ status: 'APPROVED', currency: 'INR', _count: { _all: 1 }, _sum: { totalAmount: new Prisma.Decimal('250.00') } }];
      },
      findMany: async () => {
        calls.push('invoice.findMany');
        return [{
          id: '33333333-3333-4333-8333-333333333333',
          invoiceNumber: 'INV-2026-000001',
          status: 'APPROVED',
          totalAmount: new Prisma.Decimal('250.00'),
          currency: 'INR',
          createdAt: new Date('2026-12-02T10:00:00Z'),
          dueDate: null,
          order: { orderNumber: 'ORD-2026-000001' },
        }];
      },
    },
    payment: {
      groupBy: async () => {
        calls.push('payment.groupBy');
        return [{ mode: 'UPI', _count: { _all: 1 }, _sum: { amount: new Prisma.Decimal('100.00') } }];
      },
      findMany: async () => {
        calls.push('payment.findMany');
        return [{
          id: '44444444-4444-4444-8444-444444444444',
          mode: 'UPI',
          reference: 'UTR12345',
          amount: new Prisma.Decimal('100.00'),
          paidAt: new Date('2026-12-03T10:00:00Z'),
          invoice: { invoiceNumber: 'INV-2026-000001', currency: 'INR' },
          recordedBy: { name: 'Cashier', email: 'cashier@acme.test' },
        }];
      },
    },
    user: {
      count: async () => {
        calls.push('user.count');
        return 3;
      },
    },
    $queryRaw: async (sqlObj) => {
      const text = sqlObj?.strings?.join(' ') || '';
      if (text.includes('FROM "orders"')) {
        calls.push('raw.orders');
        return [{ day: new Date('2026-12-01T00:00:00Z'), count: 1, value: '250.00' }];
      }
      if (text.includes('FROM "invoices"')) {
        calls.push('raw.invoices');
        return [{ day: new Date('2026-12-02T00:00:00Z'), count: 1, value: '250.00' }];
      }
      if (text.includes('FROM "payments"')) {
        calls.push('raw.payments');
        return [{ currency: 'INR', day: new Date('2026-12-03T00:00:00Z'), count: 1, total: '100.00', value: '100.00' }];
      }
      return [];
    },
  };
}

function buildTestServer(actorMap) {
  const prisma = createMockPrisma();
  const reportingService = createReportingService({ prisma });
  const authService = {
    authenticateAccessToken: async (token) => {
      const user = actorMap[token];
      if (!user) throw new Error('Unauthorized');
      return { user, sessionId: 'sess-1' };
    },
  };
  const app = express();
  app.use(cookieParser());
  app.use('/api/reports', createReportingRouter({ authService, reportingService }));
  app.use(errorHandler);
  return { app, prisma };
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

test('Team Member with zero permissions receives no orders, invoices, or payments data across all report endpoints', async () => {
  const { app, prisma } = buildTestServer({
    'tm-none': {
      id: 'u-1',
      role: 'TEAM_MEMBER',
      organizationId: ORG_ID,
      organization: { id: ORG_ID, name: 'Acme Corp' },
      permissions: [],
    },
  });

  await withServer(app, async (baseUrl) => {
    const headers = { Cookie: `${ACCESS_COOKIE_NAME}=tm-none` };

    const dashRes = await fetch(`${baseUrl}/api/reports/dashboard`, { headers });
    assert.equal(dashRes.status, 200);
    const dash = (await dashRes.json()).data;
    assert.equal(dash.summary.orders.total, 0);
    assert.equal(dash.summary.invoices.total, 0);
    assert.equal(dash.summary.payments.count, 0);
    assert.deepEqual(dash.recentOrders, []);
    assert.deepEqual(dash.recentPayments, []);

    const analyticsRes = await fetch(`${baseUrl}/api/reports/analytics`, { headers });
    assert.equal(analyticsRes.status, 200);
    const analytics = (await analyticsRes.json()).data;
    assert.deepEqual(analytics.trends, { orders: [], invoices: [], collections: [] });
    assert.deepEqual(analytics.distributions, { orders: [], invoices: [], paymentModes: [] });

    const txRes = await fetch(`${baseUrl}/api/reports/transactions`, { headers });
    assert.equal(txRes.status, 200);
    const tx = (await txRes.json()).data;
    assert.deepEqual(tx.results, []);
    assert.equal(tx.returned, 0);

    const csvRes = await fetch(`${baseUrl}/api/reports/transactions/export.csv`, { headers });
    assert.equal(csvRes.status, 200);
    const csv = await csvRes.text();
    assert.equal(csv.trim(), 'type,id,number,status,amount,currency,date,party,email,mode,invoiceNumber,relatedOrder,dueDate');

    assert.deepEqual(prisma.calls, []);
  });
});

test('Team Member with only ORDER_VIEW receives only orders data and CSV rows', async () => {
  const { app, prisma } = buildTestServer({
    'tm-orders': {
      id: 'u-2',
      role: 'TEAM_MEMBER',
      organizationId: ORG_ID,
      organization: { id: ORG_ID, name: 'Acme Corp' },
      permissions: ['ORDER_VIEW'],
    },
  });

  await withServer(app, async (baseUrl) => {
    const headers = { Cookie: `${ACCESS_COOKIE_NAME}=tm-orders` };

    const dash = (await (await fetch(`${baseUrl}/api/reports/dashboard`, { headers })).json()).data;
    assert.equal(dash.summary.orders.total, 2);
    assert.equal(dash.recentOrders.length, 1);
    assert.equal(dash.summary.invoices.total, 0);
    assert.equal(dash.summary.payments.count, 0);
    assert.deepEqual(dash.recentPayments, []);

    const analytics = (await (await fetch(`${baseUrl}/api/reports/analytics`, { headers })).json()).data;
    assert.equal(analytics.trends.orders.length, 1);
    assert.deepEqual(analytics.trends.invoices, []);
    assert.deepEqual(analytics.trends.collections, []);
    assert.equal(analytics.distributions.orders.length, 1);
    assert.deepEqual(analytics.distributions.invoices, []);
    assert.deepEqual(analytics.distributions.paymentModes, []);

    const tx = (await (await fetch(`${baseUrl}/api/reports/transactions`, { headers })).json()).data;
    assert.equal(tx.results.length, 1);
    assert.equal(tx.results[0].type, 'ORDER');

    const csv = await (await fetch(`${baseUrl}/api/reports/transactions/export.csv`, { headers })).text();
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^"ORDER"/);

    assert.equal(prisma.calls.includes('invoice.findMany'), false);
    assert.equal(prisma.calls.includes('payment.findMany'), false);
  });
});

test('Customer Admin receives orders, invoices, and payments data across all report endpoints', async () => {
  const { app } = buildTestServer({
    'ca': {
      id: 'u-3',
      role: 'CUSTOMER_ADMIN',
      organizationId: ORG_ID,
      organization: { id: ORG_ID, name: 'Acme Corp' },
      permissions: [],
    },
  });

  await withServer(app, async (baseUrl) => {
    const headers = { Cookie: `${ACCESS_COOKIE_NAME}=ca` };

    const dash = (await (await fetch(`${baseUrl}/api/reports/dashboard`, { headers })).json()).data;
    assert.equal(dash.summary.orders.total, 2);
    assert.equal(dash.summary.invoices.total, 1);
    assert.equal(dash.summary.payments.count, 1);
    assert.equal(dash.recentOrders.length, 1);
    assert.equal(dash.recentPayments.length, 1);

    const analytics = (await (await fetch(`${baseUrl}/api/reports/analytics`, { headers })).json()).data;
    assert.equal(analytics.trends.orders.length, 1);
    assert.equal(analytics.trends.invoices.length, 1);
    assert.equal(analytics.trends.collections.length, 1);

    const tx = (await (await fetch(`${baseUrl}/api/reports/transactions`, { headers })).json()).data;
    assert.deepEqual(tx.results.map((r) => r.type).sort(), ['INVOICE', 'ORDER', 'PAYMENT']);

    const csv = await (await fetch(`${baseUrl}/api/reports/transactions/export.csv`, { headers })).text();
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 4);
  });
});
