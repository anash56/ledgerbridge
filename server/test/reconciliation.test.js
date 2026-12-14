const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { createPaymentService } = require('../src/services/payment.service');

const ORG_ID = '11111111-1111-4111-8111-111111111111';

test('tenant reconciliation returns orderedAmount, invoicedAmount, paidAmount, balanceDue alongside legacy fields and CSV columns', async () => {
  const prisma = {
    invoice: {
      findMany: async () => ([
        {
          id: 'inv-1',
          organizationId: ORG_ID,
          invoiceNumber: 'INV-2026-000001',
          status: 'APPROVED',
          currency: 'INR',
          totalAmount: new Prisma.Decimal('1200.00'),
          dueDate: new Date('2026-12-20T00:00:00Z'),
          order: { id: 'ord-1', orderNumber: 'ORD-2026-000001', totalAmount: new Prisma.Decimal('1500.00') },
          payments: [{ amount: new Prisma.Decimal('500.00') }],
        },
      ]),
    },
  };

  const service = createPaymentService({ prisma });
  const actor = { id: 'ca-1', role: 'CUSTOMER_ADMIN', organizationId: ORG_ID, permissions: [] };

  const recon = await service.getReconciliation(actor, { page: 1, limit: 20 });
  assert.equal(recon.invoices.length, 1);
  assert.equal(recon.invoices[0].orderedAmount, '1500');
  assert.equal(recon.invoices[0].invoicedAmount, '1200');
  assert.equal(recon.invoices[0].invoiceAmount, '1200');
  assert.equal(recon.invoices[0].paidAmount, '500');
  assert.equal(recon.invoices[0].balanceDue, '700');
  assert.equal(recon.invoices[0].outstandingAmount, '700');

  const { csv } = await service.exportReconciliation(actor, {});
  const lines = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.match(lines[0], /orderedAmount/);
  assert.match(lines[0], /balanceDue/);
  assert.match(lines[0], /invoiceAmount/);
  assert.match(lines[0], /outstandingAmount/);
  assert.match(lines[1], /"1500","1200","1200","500","700","700"/);
});

