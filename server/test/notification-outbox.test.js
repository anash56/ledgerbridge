const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { createApp } = require('../src/app');
const { createTokenService } = require('../src/services/token.service');
const { createNotificationService } = require('../src/services/notification.service');
const { ACCESS_COOKIE_NAME } = require('../src/utils/cookies');

const TEST_AUTH_CONFIG = Object.freeze({
  JWT_ACCESS_SECRET: 'test-only-access-secret-key-at-least-32-chars',
  ACCESS_TOKEN_TTL: '10m',
  REFRESH_TOKEN_TTL_DAYS: 14,
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: 'lax',
  FRONTEND_ORIGIN: 'http://localhost:5173',
});

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';

function createInMemoryPrisma() {
  const orders = [];
  const notifications = [];
  const auditLogs = [];
  let seq = 1;

  const userRecord = {
    id: USER_ID,
    name: 'Test Customer Admin',
    email: 'admin@acme.test',
    role: 'CUSTOMER_ADMIN',
    status: 'ACTIVE',
    organizationId: ORG_ID,
    organization: { id: ORG_ID, name: 'Acme Corp', slug: 'acme', status: 'ACTIVE', whatsappPhoneNumber: '+919876543210' },
    permissions: [],
  };

  const prisma = {
    orders,
    notifications,
    auditLogs,
    authSession: {
      findFirst: async ({ where }) => {
        if (where.id === SESSION_ID && where.userId === USER_ID) {
          return { id: SESSION_ID, userId: USER_ID, user: userRecord };
        }
        return null;
      },
    },
    organization: {
      findUnique: async ({ where }) => (where.id === ORG_ID ? userRecord.organization : null),
    },
    order: {
      findFirst: async () => null,
      create: async ({ data }) => {
        const order = {
          id: `order-${seq++}`,
          ...data,
          items: (data.items?.create || []).map((item, idx) => ({ id: `item-${idx + 1}`, ...item })),
          createdBy: { id: USER_ID, name: userRecord.name, email: userRecord.email },
          approvedBy: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        orders.push(order);
        return order;
      },
    },
    auditLog: {
      create: async ({ data }) => {
        const entry = { id: `audit-${seq++}`, ...data, createdAt: new Date() };
        auditLogs.push(entry);
        return entry;
      },
    },
    notification: {
      create: async ({ data }) => {
        const row = {
          id: `notif-${seq++}`,
          attemptCount: 0,
          providerMessageId: null,
          errorMessage: null,
          sentAt: null,
          deliveredAt: null,
          readAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        notifications.push(row);
        return { ...row };
      },
      findUnique: async ({ where }) => {
        const row = notifications.find((item) => item.id === where.id);
        return row ? { ...row } : null;
      },
      findMany: async ({ where, take = 10 } = {}) => {
        return notifications
          .filter((item) => (!where?.status || item.status === where.status))
          .slice(0, take)
          .map((row) => ({ ...row }));
      },
      update: async ({ where, data }) => {
        const row = notifications.find((item) => item.id === where.id);
        if (!row) throw new Error('Not found');
        for (const [key, value] of Object.entries(data)) {
          if (value && typeof value === 'object' && typeof value.increment === 'number') {
            row[key] = (row[key] || 0) + value.increment;
          } else {
            row[key] = value;
          }
        }
        row.updatedAt = new Date();
        return { ...row };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const row of notifications) {
          const matchesId = !where.id || row.id === where.id;
          const matchesStatus = !where.status || row.status === where.status;
          if (matchesId && matchesStatus) {
            Object.assign(row, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    $executeRaw: async () => 1,
    $transaction: async (fn) => fn(prisma),
  };

  return prisma;
}

async function withAppServer(app, fn) {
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

function authCookie() {
  const tokenService = createTokenService({ config: TEST_AUTH_CONFIG });
  const token = tokenService.createAccessToken({ id: USER_ID, role: 'CUSTOMER_ADMIN', organizationId: ORG_ID }, SESSION_ID);
  return `${ACCESS_COOKIE_NAME}=${token}`;
}

test('order API returns immediately with a QUEUED notification before a slow provider resolves', async () => {
  const prisma = createInMemoryPrisma();
  let resolveSend;
  let sendCalls = 0;
  let providerResolved = false;
  const providerFinished = new Promise((resolve) => {
    resolveSend = () => {
      providerResolved = true;
      resolve();
    };
  });
  const slowProvider = {
    name: 'META',
    async send() {
      sendCalls += 1;
      await providerFinished;
      return { status: 'SENT', providerMessageId: 'wamid.slow-1' };
    },
  };

  const app = createApp({ prisma, authConfig: TEST_AUTH_CONFIG, notificationProvider: slowProvider });
  await withAppServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authCookie() },
      body: JSON.stringify({ items: [{ description: 'Widget', quantity: 2, unitPrice: 150 }], taxRate: 18 }),
    });
    assert.equal(res.status, 201);
    assert.equal(providerResolved, false);
    const payload = await res.json();
    assert.equal(payload.data.order.status, 'PENDING');

    assert.equal(prisma.notifications.length, 1);
    assert.ok(['QUEUED', 'PENDING'].includes(prisma.notifications[0].status));
    assert.equal(prisma.notifications[0].providerMessageId, null);

    resolveSend();
    await new Promise((resolve) => setTimeout(resolve, 30));

    assert.equal(sendCalls, 1);
    assert.equal(prisma.notifications[0].status, 'SENT');
    assert.equal(prisma.notifications[0].providerMessageId, 'wamid.slow-1');
    assert.equal(prisma.notifications[0].attemptCount, 1);
  });
});

test('failing provider records a FAILED notification row and leaves the created order unaffected', async () => {
  const prisma = createInMemoryPrisma();
  const failingProvider = {
    name: 'META',
    async send() {
      throw new Error('Meta API timeout');
    },
  };

  const app = createApp({ prisma, authConfig: TEST_AUTH_CONFIG, notificationProvider: failingProvider });
  await withAppServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authCookie() },
      body: JSON.stringify({ items: [{ description: 'Service Pack', quantity: 1, unitPrice: 500 }], taxRate: 0 }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.data.order.status, 'PENDING');
    assert.equal(prisma.orders.length, 1);

    await new Promise((resolve) => setTimeout(resolve, 30));

    assert.equal(prisma.notifications.length, 1);
    assert.equal(prisma.notifications[0].status, 'FAILED');
    assert.equal(prisma.notifications[0].attemptCount, 1);
    assert.match(prisma.notifications[0].errorMessage, /Meta API timeout/);
    assert.equal(prisma.orders[0].status, 'PENDING');
  });
});

test('two concurrent workers never claim or send the same QUEUED notification row twice', async () => {
  const prisma = createInMemoryPrisma();
  let sendCount = 0;
  const provider = {
    name: 'SIMULATOR',
    async send() {
      sendCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { status: 'SIMULATED', providerMessageId: `sim-${sendCount}` };
    },
  };

  await prisma.notification.create({
    data: {
      organizationId: ORG_ID,
      eventType: 'ORDER_PLACED',
      recipient: '+919876543210',
      message: 'Order placed',
      provider: 'SIMULATOR',
      status: 'QUEUED',
      payload: { templateName: 'ledgerbridge_order_update', templateParameters: ['Order placed'] },
    },
  });

  const workerA = createNotificationService({ prisma, provider, logger: { error: () => {} } });
  const workerB = createNotificationService({ prisma, provider, logger: { error: () => {} } });

  await Promise.all([workerA.processOutboxOnce(), workerB.processOutboxOnce()]);

  assert.equal(sendCount, 1);
  assert.equal(prisma.notifications[0].status, 'SIMULATED');
  assert.equal(prisma.notifications[0].attemptCount, 1);
  assert.ok(prisma.notifications[0].sentAt instanceof Date);
  assert.equal(prisma.notifications[0].deliveredAt, null);
  assert.equal(prisma.notifications[0].readAt, null);
});

test('claim path uses FOR UPDATE SKIP LOCKED when Prisma $queryRaw is available', async () => {
  let capturedSql = '';
  const prisma = {
    $queryRaw: async (query) => {
      capturedSql = query.strings.join(' ');
      return [];
    },
  };
  const service = createNotificationService({
    prisma,
    provider: { name: 'SIMULATOR', send: async () => ({ status: 'SIMULATED', providerMessageId: 'sim-1' }) },
  });

  await service.processOutboxOnce({ batchSize: 5 });
  assert.match(capturedSql, /FOR UPDATE SKIP LOCKED/);
  assert.match(capturedSql, /'QUEUED'::"NotificationStatus"/);
  assert.match(capturedSql, /'PENDING'::"NotificationStatus"/);
});
