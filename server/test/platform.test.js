const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const { Prisma } = require('@prisma/client');
const { createPlatformService } = require('../src/services/platform.service');
const { createPlatformRouter } = require('../src/routes/platform.routes');
const { errorHandler } = require('../src/middlewares/error-handler');
const { ACCESS_COOKIE_NAME } = require('../src/utils/cookies');

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';

function createMockPrisma() {
  const orders = [
    {
      id: 'ord-1',
      organizationId: ORG_A,
      orderNumber: 'ORD-2026-000001',
      status: 'INVOICED',
      currency: 'INR',
      subtotal: new Prisma.Decimal('1000.00'),
      taxAmount: new Prisma.Decimal('0.00'),
      totalAmount: new Prisma.Decimal('1000.00'),
      notes: null,
      createdAt: new Date('2026-12-01T10:00:00Z'),
      organization: { id: ORG_A, name: 'Alpha Traders', slug: 'alpha-traders' },
      items: [{ id: 'i1', description: 'Steel', quantity: new Prisma.Decimal('10'), unitPrice: new Prisma.Decimal('100'), lineTotal: new Prisma.Decimal('1000') }],
      createdBy: { id: 'u1', name: 'Alice', email: 'alice@alpha.test' },
      approvedBy: null,
    },
    {
      id: 'ord-2',
      organizationId: ORG_B,
      orderNumber: 'ORD-2026-000001',
      status: 'PENDING',
      currency: 'INR',
      subtotal: new Prisma.Decimal('500.00'),
      taxAmount: new Prisma.Decimal('0.00'),
      totalAmount: new Prisma.Decimal('500.00'),
      notes: null,
      createdAt: new Date('2026-12-02T10:00:00Z'),
      organization: { id: ORG_B, name: 'Beta Logistics', slug: 'beta-logistics' },
      items: [{ id: 'i2', description: 'Boxes', quantity: new Prisma.Decimal('5'), unitPrice: new Prisma.Decimal('100'), lineTotal: new Prisma.Decimal('500') }],
      createdBy: { id: 'u2', name: 'Bob', email: 'bob@beta.test' },
      approvedBy: null,
    },
  ];

  const invoices = [
    {
      id: 'inv-1',
      organizationId: ORG_A,
      invoiceNumber: 'INV-2026-000001',
      status: 'APPROVED',
      currency: 'INR',
      totalAmount: new Prisma.Decimal('1000.00'),
      dueDate: new Date('2026-12-15T00:00:00Z'),
      createdAt: new Date('2026-12-01T11:00:00Z'),
      organization: { id: ORG_A, name: 'Alpha Traders', slug: 'alpha-traders' },
      order: { id: 'ord-1', orderNumber: 'ORD-2026-000001', totalAmount: new Prisma.Decimal('1000.00') },
      payments: [{ amount: new Prisma.Decimal('400.00') }],
    },
    {
      id: 'inv-2',
      organizationId: ORG_B,
      invoiceNumber: 'INV-2026-000002',
      status: 'APPROVED',
      currency: 'INR',
      totalAmount: new Prisma.Decimal('500.00'),
      dueDate: new Date('2026-12-20T00:00:00Z'),
      createdAt: new Date('2026-12-02T11:00:00Z'),
      organization: { id: ORG_B, name: 'Beta Logistics', slug: 'beta-logistics' },
      order: { id: 'ord-2', orderNumber: 'ORD-2026-000001', totalAmount: new Prisma.Decimal('500.00') },
      payments: [],
    },
  ];

  const filterOrders = (where = {}) => orders.filter((o) => {
    if (where.organizationId && o.organizationId !== where.organizationId) return false;
    if (where.status && o.status !== where.status) return false;
    return true;
  });

  const filterInvoices = (where = {}) => invoices.filter((inv) => {
    if (where.organizationId && inv.organizationId !== where.organizationId) return false;
    return true;
  });

  return {
    order: {
      findMany: async ({ where }) => filterOrders(where),
      count: async ({ where }) => filterOrders(where).length,
    },
    invoice: {
      findMany: async ({ where }) => filterInvoices(where),
    },
    $transaction: async (ops) => Promise.all(ops),
  };
}

function buildTestServer(actorMap) {
  const prisma = createMockPrisma();
  const platformService = createPlatformService({ prisma });
  const authService = {
    authenticateAccessToken: async (token) => {
      const user = actorMap[token];
      if (!user) throw new Error('Unauthorized');
      return { user, sessionId: 'sess-1' };
    },
  };
  const app = express();
  app.use(cookieParser());
  app.use('/api/platform', createPlatformRouter({ authService, platformService }));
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

test('Platform Admin can query orders, reconciliation, and CSV across multiple organizations', async () => {
  const app = buildTestServer({
    pa: { id: 'pa-1', role: 'PLATFORM_ADMIN', organizationId: null, permissions: [] },
  });

  await withServer(app, async (baseUrl) => {
    const headers = { Cookie: `${ACCESS_COOKIE_NAME}=pa` };

    const ordersRes = await fetch(`${baseUrl}/api/platform/orders`, { headers });
    assert.equal(ordersRes.status, 200);
    const ordersData = (await ordersRes.json()).data;
    assert.equal(ordersData.orders.length, 2);
    assert.deepEqual(ordersData.orders.map((o) => o.organization.name), ['Alpha Traders', 'Beta Logistics']);

    const filteredOrdersRes = await fetch(`${baseUrl}/api/platform/orders?organizationId=${ORG_B}`, { headers });
    assert.equal(filteredOrdersRes.status, 200);
    const filteredOrders = (await filteredOrdersRes.json()).data;
    assert.equal(filteredOrders.orders.length, 1);
    assert.equal(filteredOrders.orders[0].organizationName, 'Beta Logistics');

    const reconRes = await fetch(`${baseUrl}/api/platform/reconciliation`, { headers });
    assert.equal(reconRes.status, 200);
    const recon = (await reconRes.json()).data;
    assert.equal(recon.invoices.length, 2);
    assert.equal(recon.organizationTotals.length, 2);
    assert.deepEqual(recon.organizationTotals[0], {
      organizationId: ORG_A,
      organizationName: 'Alpha Traders',
      currency: 'INR',
      invoiceCount: 1,
      ordered: '1000',
      invoiced: '1000',
      paid: '400',
      balanceDue: '600',
    });
    assert.deepEqual(recon.organizationTotals[1], {
      organizationId: ORG_B,
      organizationName: 'Beta Logistics',
      currency: 'INR',
      invoiceCount: 1,
      ordered: '500',
      invoiced: '500',
      paid: '0',
      balanceDue: '500',
    });

    const csvRes = await fetch(`${baseUrl}/api/platform/reconciliation/export.csv`, { headers });
    assert.equal(csvRes.status, 200);
    const csv = (await csvRes.text()).replace(/^\uFEFF/, '');
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 3);
    assert.match(lines[0], /^organizationName,organizationId,/);
    assert.match(lines[1], /^"Alpha Traders"/);
    assert.match(lines[2], /^"Beta Logistics"/);
  });
});

test('Customer Admin and Team Member receive 403 on all /api/platform endpoints', async () => {
  const app = buildTestServer({
    ca: { id: 'ca-1', role: 'CUSTOMER_ADMIN', organizationId: ORG_A, permissions: [] },
    tm: { id: 'tm-1', role: 'TEAM_MEMBER', organizationId: ORG_A, permissions: ['ORDER_VIEW', 'PAYMENT_VIEW'] },
  });

  await withServer(app, async (baseUrl) => {
    for (const token of ['ca', 'tm']) {
      const headers = { Cookie: `${ACCESS_COOKIE_NAME}=${token}` };
      for (const path of ['/api/platform/orders', '/api/platform/reconciliation', '/api/platform/reconciliation/export.csv']) {
        const res = await fetch(`${baseUrl}${path}`, { headers });
        assert.equal(res.status, 403, `Expected 403 for ${token} on ${path}`);
      }
    }
  });
});

