const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { Prisma } = require('@prisma/client');
const { createApp } = require('../src/app');
const { createTokenService } = require('../src/services/token.service');
const { ACCESS_COOKIE_NAME } = require('../src/utils/cookies');

const TEST_AUTH_CONFIG = Object.freeze({
  JWT_ACCESS_SECRET: 'test-only-access-secret-key-at-least-32-chars',
  ACCESS_TOKEN_TTL: '10m',
  REFRESH_TOKEN_TTL_DAYS: 14,
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: 'lax',
  FRONTEND_ORIGIN: 'http://localhost:5173',
});

const PERMISSION_CODES = [
  'ORDER_CREATE',
  'ORDER_VIEW',
  'ORDER_APPROVE',
  'INVOICE_CREATE',
  'INVOICE_VIEW',
  'INVOICE_APPROVE',
  'PAYMENT_RECORD',
  'PAYMENT_VIEW',
];

function createStatefulMockPrisma() {
  const organizations = [];
  const users = [];
  const permissions = PERMISSION_CODES.map((code) => ({
    id: randomUUID(),
    code,
    description: code,
    createdAt: new Date(),
  }));
  const userPermissions = [];
  const authSessions = [];
  const orders = [];
  const orderItems = [];
  const invoices = [];
  const invoiceItems = [];
  const payments = [];
  const notifications = [];
  const auditLogs = [];

  // Per-invoice async lock queue to simulate PostgreSQL `SELECT ... FOR UPDATE`.
  const invoiceLocks = new Map();
  async function acquireInvoiceLock(invoiceId) {
    while (invoiceLocks.get(invoiceId)) {
      await invoiceLocks.get(invoiceId);
    }
    let release;
    const promise = new Promise((resolve) => {
      release = resolve;
    });
    invoiceLocks.set(invoiceId, promise);
    return () => {
      invoiceLocks.delete(invoiceId);
      release();
    };
  }

  function hydrateUser(user) {
    if (!user) return null;
    const org = organizations.find((o) => o.id === user.organizationId) || null;
    const perms = userPermissions
      .filter((up) => up.userId === user.id)
      .map((up) => ({
        ...up,
        permission: permissions.find((p) => p.id === up.permissionId),
      }));
    return { ...user, organization: org, permissions: perms };
  }

  function hydrateOrder(order) {
    if (!order) return null;
    const createdBy = users.find((u) => u.id === order.createdById);
    const approvedBy = users.find((u) => u.id === order.approvedById);
    return {
      ...order,
      items: orderItems.filter((item) => item.orderId === order.id),
      createdBy: createdBy ? { id: createdBy.id, name: createdBy.name, email: createdBy.email } : null,
      approvedBy: approvedBy ? { id: approvedBy.id, name: approvedBy.name, email: approvedBy.email } : null,
    };
  }

  function hydrateInvoice(invoice) {
    if (!invoice) return null;
    const order = orders.find((o) => o.id === invoice.orderId);
    const createdBy = users.find((u) => u.id === invoice.createdById);
    const approvedBy = users.find((u) => u.id === invoice.approvedById);
    const invPayments = payments.filter((p) => p.invoiceId === invoice.id);
    return {
      ...invoice,
      items: invoiceItems.filter((item) => item.invoiceId === invoice.id),
      order: order ? { id: order.id, orderNumber: order.orderNumber, status: order.status, createdAt: order.createdAt, totalAmount: order.totalAmount } : null,
      createdBy: createdBy ? { id: createdBy.id, name: createdBy.name, email: createdBy.email } : null,
      approvedBy: approvedBy ? { id: approvedBy.id, name: approvedBy.name, email: approvedBy.email } : null,
      payments: invPayments,
    };
  }

  function hydratePayment(payment) {
    if (!payment) return null;
    const inv = invoices.find((i) => i.id === payment.invoiceId);
    const recorder = users.find((u) => u.id === payment.recordedById);
    return {
      ...payment,
      invoice: inv ? { id: inv.id, invoiceNumber: inv.invoiceNumber, status: inv.status, currency: inv.currency, totalAmount: inv.totalAmount, dueDate: inv.dueDate } : null,
      recordedBy: recorder ? { id: recorder.id, name: recorder.name, email: recorder.email } : null,
    };
  }

  function matchWhere(row, where = {}) {
    for (const [key, val] of Object.entries(where)) {
      if (val === undefined) continue;
      if (key === 'OR') {
        if (!val.some((sub) => matchWhere(row, sub))) return false;
        continue;
      }
      if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date)) {
        if ('in' in val) {
          if (!val.in.includes(row[key])) return false;
          continue;
        }
        if ('not' in val) {
          if (row[key] === val.not) return false;
          continue;
        }
        if ('gt' in val && !(row[key] > val.gt)) return false;
        if ('gte' in val && !(row[key] >= val.gte)) return false;
        if ('lte' in val && !(row[key] <= val.lte)) return false;
        if ('contains' in val) {
          const target = String(row[key] || '').toLowerCase();
          if (!target.includes(String(val.contains).toLowerCase())) return false;
        }
        continue;
      }
      if (row[key] !== val) return false;
    }
    return true;
  }

  const db = {
    organizations,
    users,
    orders,
    invoices,
    payments,
    organization: {
      findFirst: async ({ where }) => organizations.find((o) => matchWhere(o, where)) || null,
      findUnique: async ({ where }) => organizations.find((o) => matchWhere(o, where)) || null,
      create: async ({ data }) => {
        if (organizations.some((o) => o.slug === data.slug)) {
          const err = new Error('Unique constraint');
          err.code = 'P2002';
          throw err;
        }
        const org = { id: randomUUID(), whatsappPhoneNumber: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        organizations.push(org);
        return { ...org };
      },
      update: async ({ where, data }) => {
        const org = organizations.find((o) => o.id === where.id);
        Object.assign(org, data, { updatedAt: new Date() });
        return { ...org };
      },
    },
    user: {
      findUnique: async ({ where }) => hydrateUser(users.find((u) => matchWhere(u, where))),
      findFirst: async ({ where }) => hydrateUser(users.find((u) => matchWhere(u, where))),
      findMany: async ({ where }) => users.filter((u) => matchWhere(u, where)).map(hydrateUser),
      count: async ({ where }) => users.filter((u) => matchWhere(u, where)).length,
      create: async ({ data }) => {
        if (users.some((u) => u.email === data.email)) {
          const err = new Error('Unique constraint');
          err.code = 'P2002';
          throw err;
        }
        const user = { id: randomUUID(), organizationId: null, status: 'ACTIVE', createdAt: new Date(), updatedAt: new Date(), ...data };
        users.push(user);
        return hydrateUser(user);
      },
      update: async ({ where, data }) => {
        const user = users.find((u) => u.id === where.id);
        Object.assign(user, data, { updatedAt: new Date() });
        return hydrateUser(user);
      },
    },
    permission: {
      findMany: async ({ where }) => permissions.filter((p) => matchWhere(p, where)),
    },
    userPermission: {
      deleteMany: async ({ where }) => {
        for (let i = userPermissions.length - 1; i >= 0; i -= 1) {
          if (userPermissions[i].userId === where.userId) userPermissions.splice(i, 1);
        }
      },
      createMany: async ({ data }) => {
        for (const row of data) {
          userPermissions.push({ ...row, createdAt: new Date() });
        }
        return { count: data.length };
      },
    },
    authSession: {
      create: async ({ data }) => {
        const sess = { id: randomUUID(), revokedAt: null, createdAt: new Date(), ...data };
        authSessions.push(sess);
        return sess;
      },
      findFirst: async ({ where }) => {
        const sess = authSessions.find((s) => matchWhere(s, where));
        if (!sess) return null;
        return { ...sess, user: hydrateUser(users.find((u) => u.id === sess.userId)) };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of authSessions) {
          if (matchWhere(s, where)) {
            Object.assign(s, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    order: {
      findFirst: async ({ where }) => {
        const matching = orders.filter((o) => matchWhere(o, where)).sort((a, b) => b.createdAt - a.createdAt);
        return hydrateOrder(matching[0] || null);
      },
      findMany: async ({ where, skip = 0, take = 50 }) => {
        const matching = orders.filter((o) => matchWhere(o, where)).sort((a, b) => b.createdAt - a.createdAt);
        return matching.slice(skip, skip + take).map(hydrateOrder);
      },
      count: async ({ where }) => orders.filter((o) => matchWhere(o, where)).length,
      create: async ({ data }) => {
        const orderId = randomUUID();
        const { items, ...rest } = data;
        const order = { id: orderId, approvedById: null, approvedAt: null, createdAt: new Date(), updatedAt: new Date(), ...rest };
        orders.push(order);
        for (const item of items?.create || []) {
          orderItems.push({ id: randomUUID(), orderId, ...item });
        }
        return hydrateOrder(order);
      },
      update: async ({ where, data }) => {
        const order = orders.find((o) => o.id === where.id);
        Object.assign(order, data, { updatedAt: new Date() });
        return hydrateOrder(order);
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const o of orders) {
          if (matchWhere(o, where)) {
            Object.assign(o, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },
    orderItem: {
      findMany: async ({ where }) => orderItems.filter((i) => i.orderId === where.orderId),
      deleteMany: async ({ where }) => {
        for (let i = orderItems.length - 1; i >= 0; i -= 1) {
          if (orderItems[i].orderId === where.orderId) orderItems.splice(i, 1);
        }
      },
      createMany: async ({ data }) => {
        for (const item of data) orderItems.push({ id: randomUUID(), ...item });
        return { count: data.length };
      },
    },
    invoice: {
      findFirst: async ({ where }) => {
        const matching = invoices.filter((inv) => matchWhere(inv, where)).sort((a, b) => b.createdAt - a.createdAt);
        return hydrateInvoice(matching[0] || null);
      },
      findUnique: async ({ where }) => hydrateInvoice(invoices.find((inv) => matchWhere(inv, where)) || null),
      findMany: async ({ where, skip = 0, take = 50 }) => {
        const matching = invoices.filter((inv) => matchWhere(inv, where)).sort((a, b) => b.createdAt - a.createdAt);
        return matching.slice(skip, skip + take).map(hydrateInvoice);
      },
      count: async ({ where }) => invoices.filter((inv) => matchWhere(inv, where)).length,
      create: async ({ data }) => {
        if (invoices.some((inv) => inv.orderId === data.orderId)) {
          const err = new Error('Unique constraint');
          err.code = 'P2002';
          throw err;
        }
        const invoiceId = randomUUID();
        const { items, ...rest } = data;
        const invoice = { id: invoiceId, approvedById: null, approvedAt: null, createdAt: new Date(), updatedAt: new Date(), ...rest };
        invoices.push(invoice);
        for (const item of items?.create || []) {
          invoiceItems.push({ id: randomUUID(), invoiceId, ...item });
        }
        return hydrateInvoice(invoice);
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const inv of invoices) {
          if (matchWhere(inv, where)) {
            Object.assign(inv, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },
    payment: {
      findFirst: async ({ where }) => hydratePayment(payments.find((p) => matchWhere(p, where)) || null),
      findMany: async ({ where, skip = 0, take = 50 }) => {
        const matching = payments.filter((p) => matchWhere(p, where)).sort((a, b) => b.paidAt - a.paidAt);
        return matching.slice(skip, skip + take).map(hydratePayment);
      },
      count: async ({ where }) => payments.filter((p) => matchWhere(p, where)).length,
      aggregate: async ({ where }) => {
        const sum = payments
          .filter((p) => matchWhere(p, where))
          .reduce((acc, p) => acc.plus(p.amount), new Prisma.Decimal(0));
        return { _sum: { amount: sum } };
      },
      create: async ({ data }) => {
        if (data.reference && payments.some((p) => p.organizationId === data.organizationId && p.reference === data.reference)) {
          const err = new Error('Unique constraint');
          err.code = 'P2002';
          throw err;
        }
        const payment = { id: randomUUID(), createdAt: new Date(), ...data };
        payments.push(payment);
        return hydratePayment(payment);
      },
    },
    notification: {
      create: async ({ data }) => {
        const row = { id: randomUUID(), attemptCount: 0, createdAt: new Date(), updatedAt: new Date(), ...data };
        notifications.push(row);
        return row;
      },
      findUnique: async ({ where }) => notifications.find((n) => n.id === where.id) || null,
      findMany: async ({ where, take = 10 } = {}) => notifications.filter((n) => matchWhere(n, where)).slice(0, take),
      update: async ({ where, data }) => {
        const row = notifications.find((n) => n.id === where.id);
        if (!row) return null;
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && typeof v.increment === 'number') row[k] = (row[k] || 0) + v.increment;
          else row[k] = v;
        }
        return row;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const n of notifications) {
          if (matchWhere(n, where)) {
            Object.assign(n, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(row);
        return row;
      },
    },
    $executeRaw: async () => 1,
    $queryRaw: async (sqlObj, ...values) => {
      const text = Array.isArray(sqlObj) ? sqlObj.join(' ') : (sqlObj?.strings?.join(' ') || '');
      const params = Array.isArray(sqlObj) ? values : (sqlObj?.values || values);
      if (text.includes('FOR UPDATE') && text.includes('FROM invoices')) {
        const [invoiceId, organizationId] = params;
        const release = await acquireInvoiceLock(invoiceId);
        activeReleaseFns.push(release);
        const found = invoices.filter((i) => i.id === invoiceId && i.organizationId === organizationId);
        return found.map((i) => ({ id: i.id }));
      }
      if (text.includes('FOR UPDATE SKIP LOCKED')) {
        return [];
      }
      return [];
    },
    $transaction: async (fnOrOps) => {
      if (Array.isArray(fnOrOps)) return Promise.all(fnOrOps);
      const txReleases = [];
      const txProxy = {
        ...db,
        $queryRaw: async (sqlObj, ...values) => {
          const text = Array.isArray(sqlObj) ? sqlObj.join(' ') : (sqlObj?.strings?.join(' ') || '');
          const params = Array.isArray(sqlObj) ? values : (sqlObj?.values || values);
          if (text.includes('FOR UPDATE') && text.includes('FROM invoices')) {
            const [invoiceId, organizationId] = params;
            const release = await acquireInvoiceLock(invoiceId);
            txReleases.push(release);
            const found = invoices.filter((i) => i.id === invoiceId && i.organizationId === organizationId);
            return found.map((i) => ({ id: i.id }));
          }
          return [];
        },
      };
      try {
        return await fnOrOps(txProxy);
      } finally {
        for (const release of txReleases) release();
      }
    },
  };
  const activeReleaseFns = [];

  return db;
}

async function setupAppWithSeedAdmin() {
  const prisma = createStatefulMockPrisma();
  const tokenService = createTokenService({ config: TEST_AUTH_CONFIG });
  const platformAdmin = await prisma.user.create({
    data: {
      name: 'Platform Admin',
      email: 'platform@ledgerbridge.local',
      passwordHash: await bcrypt.hash('PlatformPass123!', 4),
      role: 'PLATFORM_ADMIN',
      status: 'ACTIVE',
      organizationId: null,
    },
  });

  const provider = {
    name: 'SIMULATOR',
    send: async () => ({ status: 'SIMULATED', providerMessageId: `sim-${randomUUID()}` }),
  };

  const app = createApp({ prisma, authConfig: TEST_AUTH_CONFIG, notificationProvider: provider });

  async function issueCookieFor(user) {
    const sess = await prisma.authSession.create({
      data: { userId: user.id, refreshTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 86400000) },
    });
    const token = tokenService.createAccessToken(user, sess.id);
    return `${ACCESS_COOKIE_NAME}=${token}`;
  }

  return { prisma, app, platformAdmin, issueCookieFor };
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

async function jsonReq(baseUrl, path, { method = 'GET', cookie, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text };
}

test('core business workflows: org onboarding, tenant isolation, permissions, order->invoice->payment lifecycle, concurrency, and CSV export', async () => {
  const { prisma, app, platformAdmin, issueCookieFor } = await setupAppWithSeedAdmin();
  const paCookie = await issueCookieFor(platformAdmin);

  await withServer(app, async (baseUrl) => {
    // 1. Platform Admin creates two organizations + Customer Admins
    const orgARes = await jsonReq(baseUrl, '/api/organizations', {
      method: 'POST',
      cookie: paCookie,
      body: { name: 'Alpha Manufacturing', admin: { name: 'Alice Admin', email: 'alice@alpha.test', password: 'StrongPassword123!' } },
    });
    assert.equal(orgARes.status, 201);
    const orgA = orgARes.json.data.organization;
    const aliceUser = prisma.users.find((u) => u.email === 'alice@alpha.test');
    const aliceCookie = await issueCookieFor(aliceUser);

    const orgBRes = await jsonReq(baseUrl, '/api/organizations', {
      method: 'POST',
      cookie: paCookie,
      body: { name: 'Beta Retail', admin: { name: 'Bob Admin', email: 'bob@beta.test', password: 'StrongPassword123!' } },
    });
    assert.equal(orgBRes.status, 201);
    const bobUser = prisma.users.find((u) => u.email === 'bob@beta.test');
    const bobCookie = await issueCookieFor(bobUser);

    // 2. Customer Admin team-member isolation across two orgs
    const memberARes = await jsonReq(baseUrl, '/api/team/members', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: 'Alpha Clerk', email: 'clerk@alpha.test', password: 'StrongPassword123!' },
    });
    assert.equal(memberARes.status, 201);
    const memberA = memberARes.json.data.member;
    const memberACookie = await issueCookieFor(prisma.users.find((u) => u.id === memberA.id));

    const memberBRes = await jsonReq(baseUrl, '/api/team/members', {
      method: 'POST',
      cookie: bobCookie,
      body: { name: 'Beta Clerk', email: 'clerk@beta.test', password: 'StrongPassword123!' },
    });
    assert.equal(memberBRes.status, 201);
    const memberB = memberBRes.json.data.member;

    // Org A admin sees only Org A members and cannot modify Org B member
    const listARes = await jsonReq(baseUrl, '/api/team/members', { cookie: aliceCookie });
    assert.equal(listARes.status, 200);
    assert.deepEqual(listARes.json.data.members.map((m) => m.id), [memberA.id]);

    const crossTeamUpdate = await jsonReq(baseUrl, `/api/team/members/${memberB.id}`, {
      method: 'PATCH',
      cookie: aliceCookie,
      body: { status: 'DISABLED' },
    });
    assert.equal(crossTeamUpdate.status, 404);

    // 3. Permission enforcement for ORDER_CREATE, ORDER_APPROVE, INVOICE_CREATE, INVOICE_APPROVE, PAYMENT_RECORD
    // Start with zero permissions -> all 5 actions fail with 403 PERMISSION_REQUIRED
    const noOrderCreate = await jsonReq(baseUrl, '/api/orders', {
      method: 'POST',
      cookie: memberACookie,
      body: { items: [{ description: 'Item 1', quantity: 1, unitPrice: 1000 }], taxRate: 0 },
    });
    assert.equal(noOrderCreate.status, 403);

    // Grant ORDER_CREATE only -> can create order, cannot approve
    await jsonReq(baseUrl, `/api/team/members/${memberA.id}/permissions`, {
      method: 'PUT',
      cookie: aliceCookie,
      body: { permissions: ['ORDER_CREATE', 'ORDER_VIEW'] },
    });
    const orderCreateRes = await jsonReq(baseUrl, '/api/orders', {
      method: 'POST',
      cookie: memberACookie,
      body: { items: [{ description: 'Steel Rods', quantity: 2, unitPrice: 500 }], taxRate: 0 },
    });
    assert.equal(orderCreateRes.status, 201);
    const orderA = orderCreateRes.json.data.order;
    assert.equal(orderA.status, 'PENDING');
    assert.equal(orderA.totalAmount, '1000');

    const noOrderApprove = await jsonReq(baseUrl, `/api/orders/${orderA.id}/approve`, {
      method: 'POST',
      cookie: memberACookie,
    });
    assert.equal(noOrderApprove.status, 403);

    // Try invalid transition: invoice a PENDING order before approval (using Customer Admin) -> 409
    const invoicePendingRes = await jsonReq(baseUrl, '/api/invoices', {
      method: 'POST',
      cookie: aliceCookie,
      body: { orderId: orderA.id },
    });
    assert.equal(invoicePendingRes.status, 409);

    // Grant ORDER_APPROVE -> approve order (Pending -> Approved)
    await jsonReq(baseUrl, `/api/team/members/${memberA.id}/permissions`, {
      method: 'PUT',
      cookie: aliceCookie,
      body: { permissions: ['ORDER_APPROVE', 'ORDER_VIEW'] },
    });
    const approveOrderRes = await jsonReq(baseUrl, `/api/orders/${orderA.id}/approve`, {
      method: 'POST',
      cookie: memberACookie,
    });
    assert.equal(approveOrderRes.status, 200);
    assert.equal(approveOrderRes.json.data.order.status, 'APPROVED');

    // Invalid transition: reject or re-approve an already APPROVED order -> 409
    const reApproveOrder = await jsonReq(baseUrl, `/api/orders/${orderA.id}/approve`, {
      method: 'POST',
      cookie: memberACookie,
    });
    assert.equal(reApproveOrder.status, 409);
    const editApprovedOrder = await jsonReq(baseUrl, `/api/orders/${orderA.id}`, {
      method: 'PATCH',
      cookie: aliceCookie,
      body: { notes: 'Should fail' },
    });
    assert.equal(editApprovedOrder.status, 409);

    // Without INVOICE_CREATE -> 403
    const noInvoiceCreate = await jsonReq(baseUrl, '/api/invoices', {
      method: 'POST',
      cookie: memberACookie,
      body: { orderId: orderA.id },
    });
    assert.equal(noInvoiceCreate.status, 403);

    // Grant INVOICE_CREATE -> create invoice (Approved -> Invoiced), cannot approve invoice yet
    await jsonReq(baseUrl, `/api/team/members/${memberA.id}/permissions`, {
      method: 'PUT',
      cookie: aliceCookie,
      body: { permissions: ['INVOICE_CREATE', 'INVOICE_VIEW'] },
    });
    const createInvRes = await jsonReq(baseUrl, '/api/invoices', {
      method: 'POST',
      cookie: memberACookie,
      body: { orderId: orderA.id },
    });
    assert.equal(createInvRes.status, 201);
    const invoiceA = createInvRes.json.data.invoice;
    assert.equal(invoiceA.status, 'DRAFT');

    // Order is now INVOICED
    const fetchedOrderA = await jsonReq(baseUrl, `/api/orders/${orderA.id}`, { cookie: aliceCookie });
    assert.equal(fetchedOrderA.json.data.order.status, 'INVOICED');

    // 4. Duplicate invoice for the same order is rejected
    const dupInvRes = await jsonReq(baseUrl, '/api/invoices', {
      method: 'POST',
      cookie: memberACookie,
      body: { orderId: orderA.id },
    });
    assert.equal(dupInvRes.status, 409);

    // Without INVOICE_APPROVE -> 403
    const noInvApprove = await jsonReq(baseUrl, `/api/invoices/${invoiceA.id}/approve`, {
      method: 'POST',
      cookie: memberACookie,
    });
    assert.equal(noInvApprove.status, 403);

    // Payment against DRAFT invoice rejected -> 409
    const payDraft = await jsonReq(baseUrl, '/api/payments', {
      method: 'POST',
      cookie: aliceCookie,
      body: { invoiceId: invoiceA.id, mode: 'UPI', amount: '100', reference: 'UTR-DRAFT' },
    });
    assert.equal(payDraft.status, 409);

    // Grant INVOICE_APPROVE -> approve invoice
    await jsonReq(baseUrl, `/api/team/members/${memberA.id}/permissions`, {
      method: 'PUT',
      cookie: aliceCookie,
      body: { permissions: ['INVOICE_APPROVE', 'INVOICE_VIEW'] },
    });
    const approveInvRes = await jsonReq(baseUrl, `/api/invoices/${invoiceA.id}/approve`, {
      method: 'POST',
      cookie: memberACookie,
    });
    assert.equal(approveInvRes.status, 200);
    assert.equal(approveInvRes.json.data.invoice.status, 'APPROVED');

    // Without PAYMENT_RECORD -> 403
    const noPayRecord = await jsonReq(baseUrl, '/api/payments', {
      method: 'POST',
      cookie: memberACookie,
      body: { invoiceId: invoiceA.id, mode: 'UPI', amount: '400', reference: 'UTR-001' },
    });
    assert.equal(noPayRecord.status, 403);

    // Grant PAYMENT_RECORD + PAYMENT_VIEW -> partial payment succeeds
    await jsonReq(baseUrl, `/api/team/members/${memberA.id}/permissions`, {
      method: 'PUT',
      cookie: aliceCookie,
      body: { permissions: ['PAYMENT_RECORD', 'PAYMENT_VIEW'] },
    });
    const partialPayRes = await jsonReq(baseUrl, '/api/payments', {
      method: 'POST',
      cookie: memberACookie,
      body: { invoiceId: invoiceA.id, mode: 'UPI', amount: '400', reference: 'UTR-001' },
    });
    assert.equal(partialPayRes.status, 201);
    const paymentA = partialPayRes.json.data.payment;

    // Overpayment is rejected (remaining balance is 600)
    const overpayRes = await jsonReq(baseUrl, '/api/payments', {
      method: 'POST',
      cookie: memberACookie,
      body: { invoiceId: invoiceA.id, mode: 'NEFT', amount: '601', reference: 'UTR-OVER' },
    });
    assert.equal(overpayRes.status, 409);

    // Concurrent overpayment is prevented (two simultaneous 500 payments against 600 remaining)
    const [conc1, conc2] = await Promise.all([
      jsonReq(baseUrl, '/api/payments', {
        method: 'POST',
        cookie: memberACookie,
        body: { invoiceId: invoiceA.id, mode: 'NEFT', amount: '500', reference: 'UTR-CONC-1' },
      }),
      jsonReq(baseUrl, '/api/payments', {
        method: 'POST',
        cookie: aliceCookie,
        body: { invoiceId: invoiceA.id, mode: 'NEFT', amount: '500', reference: 'UTR-CONC-2' },
      }),
    ]);
    const statuses = [conc1.status, conc2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    // 5. Cross-tenant ID substitution on order, invoice, and payment returns 404
    const crossOrder = await jsonReq(baseUrl, `/api/orders/${orderA.id}`, { cookie: bobCookie });
    assert.equal(crossOrder.status, 404);
    const crossInvoice = await jsonReq(baseUrl, `/api/invoices/${invoiceA.id}`, { cookie: bobCookie });
    assert.equal(crossInvoice.status, 404);
    const crossPayment = await jsonReq(baseUrl, `/api/payments/${paymentA.id}`, { cookie: bobCookie });
    assert.equal(crossPayment.status, 404);

    // 6. CSV export respects tenant scope and filters
    // Create an order in Org B so Org B has its own record
    const orderBRes = await jsonReq(baseUrl, '/api/orders', {
      method: 'POST',
      cookie: bobCookie,
      body: { items: [{ description: 'Beta Item', quantity: 1, unitPrice: 250 }], taxRate: 0 },
    });
    assert.equal(orderBRes.status, 201);
    const orderB = orderBRes.json.data.order;

    // Org A CSV export does NOT contain Org B's order and honors userId/status filters
    const csvAllA = await jsonReq(baseUrl, '/api/reports/transactions/export.csv', { cookie: aliceCookie });
    assert.equal(csvAllA.status, 200);
    assert.equal(csvAllA.text.includes(orderB.id), false);
    assert.equal(csvAllA.text.includes(orderA.orderNumber), true);
    assert.equal(csvAllA.text.includes(invoiceA.invoiceNumber), true);

    const csvFilteredUser = await jsonReq(baseUrl, `/api/reports/transactions/export.csv?userId=${memberA.id}`, { cookie: aliceCookie });
    assert.equal(csvFilteredUser.status, 200);
    assert.equal(csvFilteredUser.text.includes('UTR-001'), true);

    // Org B cannot pass Org A's organizationId in CSV export -> 404
    const crossCsv = await jsonReq(baseUrl, `/api/reports/transactions/export.csv?organizationId=${orgA.id}`, { cookie: bobCookie });
    assert.equal(crossCsv.status, 404);
  });
});
