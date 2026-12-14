const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { createApp } = require('../src/app');
const { resolveRuntimeDatabaseUrl, warmUpDatabase } = require('../src/database/prisma');

const TEST_AUTH_CONFIG = Object.freeze({
  JWT_ACCESS_SECRET: 'test-only-access-secret-key-at-least-32-chars',
  ACCESS_TOKEN_TTL: '10m',
  REFRESH_TOKEN_TTL_DAYS: 14,
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: 'lax',
  FRONTEND_ORIGIN: 'http://localhost:5173',
});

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

test('resolveRuntimeDatabaseUrl adds Neon pooler and timeout params without overriding existing values', () => {
  const neonPooler = resolveRuntimeDatabaseUrl('postgresql://user:pass@ep-cool-123-pooler.us-east-2.aws.neon.tech/ledgerbridge');
  const parsed = new URL(neonPooler);
  assert.equal(parsed.searchParams.get('connect_timeout'), '30');
  assert.equal(parsed.searchParams.get('sslmode'), 'require');
  assert.equal(parsed.searchParams.get('pgbouncer'), 'true');
  assert.equal(parsed.searchParams.get('connection_limit'), '1');

  const custom = resolveRuntimeDatabaseUrl('postgresql://user:pass@localhost:5433/db?connect_timeout=10');
  assert.equal(new URL(custom).searchParams.get('connect_timeout'), '10');
});

test('warmUpDatabase retries SELECT 1 until database responds', async () => {
  let attempts = 0;
  const mockClient = {
    $queryRaw: async () => {
      attempts += 1;
      if (attempts < 2) throw new Error('Compute waking up');
      return [{ '?column?': 1 }];
    },
  };
  const ok = await warmUpDatabase(mockClient, { retries: 3, delayMs: 5, logger: { info: () => {}, error: () => {} } });
  assert.equal(ok, true);
  assert.equal(attempts, 2);
});

test('GET /api/health checks DB with SELECT 1 and returns db status', async () => {
  let queried = false;
  const prismaOk = {
    $queryRaw: async () => {
      queried = true;
      return [{ '?column?': 1 }];
    },
  };
  const appOk = createApp({ prisma: prismaOk, authConfig: TEST_AUTH_CONFIG, notificationProvider: { name: 'SIMULATOR', send: async () => ({}) } });
  await withServer(appOk, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { success: true, data: { status: 'ok', db: 'ok' } });
    assert.equal(queried, true);
  });

  const prismaDown = {
    $queryRaw: async () => {
      throw new Error('DB unreachable');
    },
  };
  const appDown = createApp({ prisma: prismaDown, authConfig: TEST_AUTH_CONFIG, notificationProvider: { name: 'SIMULATOR', send: async () => ({}) } });
  await withServer(appDown, async (baseUrl) => {
    const origErr = console.error;
    console.error = () => {};
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.deepEqual(body, { success: false, data: { status: 'degraded', db: 'unavailable' } });
    } finally {
      console.error = origErr;
    }
  });
});

test('POST /api/auth/login logs in cleanly and returns 401 for bad password', async () => {
  const passwordHash = await bcrypt.hash('CorrectPass123!', 4);
  const userRow = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Admin',
    email: 'admin@acme.test',
    passwordHash,
    role: 'PLATFORM_ADMIN',
    status: 'ACTIVE',
    organizationId: null,
    organization: null,
    permissions: [],
  };
  let lastLoginUpdated = false;
  let sessionCreated = false;
  const prisma = {
    user: {
      findUnique: async ({ where }) => (where.email === userRow.email ? userRow : null),
      update: async () => {
        lastLoginUpdated = true;
        return userRow;
      },
    },
    authSession: {
      create: async () => {
        sessionCreated = true;
        return { id: '22222222-2222-4222-8222-222222222222' };
      },
    },
  };
  const app = createApp({ prisma, authConfig: TEST_AUTH_CONFIG, notificationProvider: { name: 'SIMULATOR', send: async () => ({}) } });

  await withServer(app, async (baseUrl) => {
    const okRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@acme.test', password: 'CorrectPass123!' }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(lastLoginUpdated, true);
    assert.equal(sessionCreated, true);

    const badRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@acme.test', password: 'WrongPassword123!' }),
    });
    assert.equal(badRes.status, 401);
    const badJson = await badRes.json();
    assert.equal(badJson.error.code, 'INVALID_CREDENTIALS');
  });
});

