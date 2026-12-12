const test = require('node:test');
const assert = require('node:assert/strict');
// The overlay is intended to run inside the full repository. This small stub
// keeps the same service tests runnable when validating the ZIP in isolation.
const Module = require('node:module');
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === '../utils/http-error' && parent?.filename?.includes('notification.service.js')) {
    return { HttpError: class HttpError extends Error { constructor(status, message, code) { super(message); this.statusCode = status; this.code = code; } } };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { createNotificationService } = require('../src/services/notification.service');
Module._load = originalLoad;

const actor = { id: 'user-1', role: 'CUSTOMER_ADMIN', organizationId: 'org-1' };
const baseNotification = {
  id: 'notif-1', organizationId: 'org-1', recipient: '+919876543210',
  provider: 'META', status: 'FAILED', attemptCount: 1,
  providerMessageId: null, sentAt: null, deliveredAt: null, readAt: null,
};

function setup({ notification = { ...baseNotification }, maxAttempts = 3, providerSend } = {}) {
  let row = { ...notification };
  let sendCount = 0;
  const prisma = {
    notification: {
      findFirst: async ({ where }) => where.organizationId ? (row.organizationId === where.organizationId && row.id === where.id ? { ...row } : null) : (row.providerMessageId === where.providerMessageId ? { ...row } : null),
      findUnique: async ({ where }) => where?.id === row.id ? { ...row } : null,
      update: async ({ data }) => {
        row = { ...row, ...data, attemptCount: data.attemptCount?.increment ? row.attemptCount + data.attemptCount.increment : row.attemptCount };
        return { ...row };
      },
      updateMany: async ({ where, data }) => {
        const matches = Object.entries(where).every(([key, value]) => row[key] === value);
        if (!matches) return { count: 0 };
        row = { ...row, ...data };
        return { count: 1 };
      },
      create: async ({ data }) => { row = { id: 'notif-new', attemptCount: 0, ...data }; return { ...row }; },
    },
    organization: { findUnique: async () => ({ whatsappPhoneNumber: '+919876543210' }) },
    $transaction: async (ops) => Promise.all(ops),
  };
  const provider = {
    name: 'META',
    send: async (args) => { sendCount += 1; return providerSend ? providerSend(args) : { status: 'SENT', providerMessageId: `wamid-${sendCount}` }; },
  };
  const service = createNotificationService({ prisma, provider, maxAttempts, logger: { error() {} } });
  return { service, prisma, get row() { return row; }, get sendCount() { return sendCount; } };
}

test('retry claims a failed notification and dispatches exactly once', async () => {
  const ctx = setup();
  const result = await ctx.service.retry(actor, 'notif-1');
  assert.equal(ctx.sendCount, 1);
  assert.equal(result.status, 'SENT');
  assert.equal(result.attemptCount, 2);
});

test('retry refuses once maximum attempts have been reached', async () => {
  const ctx = setup({ notification: { ...baseNotification, attemptCount: 3 }, maxAttempts: 3 });
  await assert.rejects(ctx.service.retry(actor, 'notif-1'), (error) => error.code === 'NOTIFICATION_RETRY_LIMIT_REACHED');
  assert.equal(ctx.sendCount, 0);
});

test('concurrent retry claims cannot both dispatch', async () => {
  const ctx = setup();
  const results = await Promise.allSettled([
    ctx.service.retry(actor, 'notif-1'),
    ctx.service.retry(actor, 'notif-1'),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(ctx.sendCount, 1);
});

test('Meta status callbacks ignore duplicate and out-of-order transitions', async () => {
  const ctx = setup({ notification: { ...baseNotification, status: 'READ', attemptCount: 1, providerMessageId: 'wamid-1' } });
  const duplicate = await ctx.service.applyMetaStatuses([{ id: 'wamid-1', status: 'read' }]);
  const stale = await ctx.service.applyMetaStatuses([{ id: 'wamid-1', status: 'delivered' }]);
  assert.deepEqual(duplicate, []);
  assert.deepEqual(stale, []);
  assert.equal(ctx.row.status, 'READ');
});

test('Meta status callbacks conditionally update current state', async () => {
  const ctx = setup({ notification: { ...baseNotification, status: 'SENT', attemptCount: 1, providerMessageId: 'wamid-1' } });
  const result = await ctx.service.applyMetaStatuses([{ id: 'wamid-1', status: 'delivered' }]);
  assert.deepEqual(result, ['notif-1']);
  assert.equal(ctx.row.status, 'DELIVERED');
});

test('organization members cannot access another organization notification', async () => {
  const ctx = setup({ notification: { ...baseNotification, organizationId: 'org-2' } });
  await assert.rejects(ctx.service.get(actor, 'notif-1'), (error) => error.statusCode === 404 || error.status === 404);
});
