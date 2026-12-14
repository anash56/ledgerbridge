const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { createOrderService } = require('../src/services/order.service');
const { HttpError } = require('../src/utils/http-error');

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const ORDER_ID = '22222222-2222-4222-8222-222222222222';

test('updateOrder returns 409 when order status changes before final conditional updateMany', async () => {
  let deleteItemsCalled = false;
  let capturedWhere = null;
  const prisma = {
    order: {
      findFirst: async () => ({
        id: ORDER_ID,
        organizationId: ORG_ID,
        orderNumber: 'ORD-2026-000001',
        status: 'PENDING',
        subtotal: new Prisma.Decimal('100.00'),
        taxAmount: new Prisma.Decimal('0.00'),
        totalAmount: new Prisma.Decimal('100.00'),
        notes: 'Initial',
      }),
      updateMany: async ({ where }) => {
        capturedWhere = where;
        return { count: 0 };
      },
    },
    orderItem: {
      findMany: async () => [{ description: 'Item 1', quantity: new Prisma.Decimal('1'), unitPrice: new Prisma.Decimal('100'), lineTotal: new Prisma.Decimal('100') }],
      deleteMany: async () => { deleteItemsCalled = true; return { count: 1 }; },
      createMany: async () => ({ count: 1 }),
    },
    $transaction: async (fn) => fn(prisma),
  };

  const service = createOrderService({ prisma });
  const actor = { id: 'u-1', role: 'CUSTOMER_ADMIN', organizationId: ORG_ID, permissions: [] };

  await assert.rejects(
    () => service.updateOrder(actor, ORDER_ID, { items: [{ description: 'Updated', quantity: 2, unitPrice: 100 }] }),
    (err) => err instanceof HttpError && err.statusCode === 409 && err.code === 'ORDER_NOT_EDITABLE',
  );
  assert.deepEqual(capturedWhere, { id: ORDER_ID, organizationId: ORG_ID, status: 'PENDING' });
  assert.equal(deleteItemsCalled, false);
});

