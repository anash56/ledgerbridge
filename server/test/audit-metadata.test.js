const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { createAuditMetadata } = require('../src/services/audit.service');
const { createOrderService } = require('../src/services/order.service');
const { createInvoiceService } = require('../src/services/invoice.service');
const { createTeamService } = require('../src/services/team.service');
const { createOrganizationService } = require('../src/services/organization.service');

const ORG_ID = '11111111-1111-4111-8111-111111111111';

test('createAuditMetadata strips passwordHash, tokens, and secrets from nested objects', () => {
  const metadata = createAuditMetadata({
    before: { name: 'Old', passwordHash: 'secret-hash', refreshToken: 'tok-1' },
    after: { name: 'New', nested: { accessToken: 'tok-2', secret: 'abc', safe: true } },
  });
  assert.deepEqual(metadata, {
    before: { name: 'Old' },
    after: { name: 'New', nested: { safe: true } },
  });
});

test('create and update services record standardized { after } and { before, after } audit metadata', async () => {
  const auditLogs = [];
  const prisma = {
    order: {
      findFirst: async () => ({
        id: 'ord-1',
        organizationId: ORG_ID,
        orderNumber: 'ORD-2026-000001',
        status: 'PENDING',
        currency: 'INR',
        subtotal: new Prisma.Decimal('100.00'),
        taxAmount: new Prisma.Decimal('0.00'),
        totalAmount: new Prisma.Decimal('100.00'),
        notes: 'Initial',
        approvedById: null,
        approvedAt: null,
        items: [{ id: 'i1', description: 'A', quantity: new Prisma.Decimal('1'), unitPrice: new Prisma.Decimal('100'), lineTotal: new Prisma.Decimal('100') }],
        createdBy: { id: 'u1', name: 'Admin', email: 'a@x.test' },
        approvedBy: null,
      }),
      create: async ({ data }) => ({
        id: 'ord-1',
        ...data,
        items: [{ id: 'i1', ...data.items.create[0] }],
        createdBy: { id: 'u1', name: 'Admin', email: 'a@x.test' },
        approvedBy: null,
      }),
      updateMany: async () => ({ count: 1 }),
      update: async ({ data }) => ({
        id: 'ord-1',
        organizationId: ORG_ID,
        orderNumber: 'ORD-2026-000001',
        currency: 'INR',
        subtotal: new Prisma.Decimal('100.00'),
        taxAmount: new Prisma.Decimal('0.00'),
        totalAmount: new Prisma.Decimal('100.00'),
        items: [],
        createdBy: { id: 'u1', name: 'Admin', email: 'a@x.test' },
        approvedBy: { id: 'u1', name: 'Admin', email: 'a@x.test' },
        ...data,
      }),
    },
    orderItem: {
      findMany: async () => [{ description: 'A', quantity: new Prisma.Decimal('1'), unitPrice: new Prisma.Decimal('100'), lineTotal: new Prisma.Decimal('100') }],
      deleteMany: async () => ({ count: 1 }),
      createMany: async () => ({ count: 1 }),
    },
    invoice: {
      findFirst: async () => ({
        id: 'inv-1',
        organizationId: ORG_ID,
        invoiceNumber: 'INV-2026-000001',
        status: 'DRAFT',
        currency: 'INR',
        subtotal: new Prisma.Decimal('100.00'),
        taxAmount: new Prisma.Decimal('0.00'),
        totalAmount: new Prisma.Decimal('100.00'),
        dueDate: null,
        approvedById: null,
        approvedAt: null,
        items: [],
        order: { id: 'ord-1', orderNumber: 'ORD-2026-000001', status: 'INVOICED', createdAt: new Date() },
        createdBy: { id: 'u1', name: 'Admin', email: 'a@x.test' },
        approvedBy: null,
      }),
      updateMany: async () => ({ count: 1 }),
    },
    user: {
      findFirst: async () => ({ id: 'tm-1', name: 'Old Name', email: 'tm@x.test', role: 'TEAM_MEMBER', status: 'ACTIVE', organizationId: ORG_ID, permissions: [] }),
      create: async ({ data }) => ({ id: 'tm-1', ...data, createdAt: new Date(), updatedAt: new Date(), permissions: [] }),
      update: async ({ data }) => ({ id: 'tm-1', name: data.name || 'Old Name', email: 'tm@x.test', role: 'TEAM_MEMBER', status: data.status || 'ACTIVE', organizationId: ORG_ID, createdAt: new Date(), updatedAt: new Date(), permissions: [] }),
    },
    organization: {
      findUnique: async () => ({ id: ORG_ID, name: 'Acme', slug: 'acme', status: 'ACTIVE' }),
      create: async ({ data }) => ({ id: ORG_ID, ...data, createdAt: new Date(), updatedAt: new Date() }),
      update: async ({ data }) => ({ id: ORG_ID, name: 'Acme', slug: 'acme', ...data }),
    },
    auditLog: {
      create: async ({ data }) => {
        auditLogs.push(data);
        return data;
      },
    },
    $executeRaw: async () => 1,
    $transaction: async (fn) => fn(prisma),
  };

  const ca = { id: 'u1', role: 'CUSTOMER_ADMIN', organizationId: ORG_ID, permissions: [] };
  const pa = { id: 'pa-1', role: 'PLATFORM_ADMIN', organizationId: null, permissions: [] };

  const orderService = createOrderService({ prisma, clock: () => new Date('2026-12-14T00:00:00Z') });
  const invoiceService = createInvoiceService({ prisma, clock: () => new Date('2026-12-14T00:00:00Z') });
  const teamService = createTeamService({ prisma });
  const orgService = createOrganizationService({ prisma });

  await orderService.createOrder(ca, { items: [{ description: 'A', quantity: 1, unitPrice: 100 }], taxRate: 0 });
  await orderService.updateOrder(ca, 'ord-1', { notes: 'Updated' });
  await orderService.decideOrder(ca, 'ord-1', 'APPROVE');
  await invoiceService.updateInvoice(ca, 'inv-1', { dueDate: new Date('2026-12-31T00:00:00Z') });
  await invoiceService.approveInvoice(ca, 'inv-1');
  await teamService.createMember(ca, { name: 'Member', email: 'tm@x.test', password: 'StrongPassword123!' });
  await teamService.updateMember(ca, 'tm-1', { status: 'DISABLED' });
  await orgService.create(pa, { name: 'Acme', admin: { name: 'Admin', email: 'a@x.test', password: 'StrongPassword123!' } });
  await orgService.updateStatus(pa, ORG_ID, 'SUSPENDED');

  const byAction = Object.fromEntries(auditLogs.map((entry) => [entry.action, entry.metadata]));

  for (const createAction of ['ORDER_CREATED', 'TEAM_MEMBER_CREATED', 'ORGANIZATION_CREATED']) {
    assert.ok(byAction[createAction].after, `${createAction} should have metadata.after`);
    assert.equal(byAction[createAction].before, undefined);
    assert.equal(JSON.stringify(byAction[createAction]).includes('passwordHash'), false);
  }

  for (const updateAction of ['ORDER_UPDATED', 'ORDER_APPROVED', 'INVOICE_UPDATED', 'INVOICE_APPROVED', 'TEAM_MEMBER_UPDATED', 'ORGANIZATION_STATUS_UPDATED']) {
    assert.ok(byAction[updateAction].before, `${updateAction} should have metadata.before`);
    assert.ok(byAction[updateAction].after, `${updateAction} should have metadata.after`);
  }
  assert.equal(byAction.TEAM_MEMBER_UPDATED.before.status, 'ACTIVE');
  assert.equal(byAction.TEAM_MEMBER_UPDATED.after.status, 'DISABLED');
  assert.equal(byAction.ORGANIZATION_STATUS_UPDATED.before.status, 'ACTIVE');
  assert.equal(byAction.ORGANIZATION_STATUS_UPDATED.after.status, 'SUSPENDED');
});

