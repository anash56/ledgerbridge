const { z } = require('zod');

const paymentIdSchema = z.string().uuid();

const amountSchema = z.union([
  z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Amount must have at most two decimal places.'),
  z.number().finite().positive(),
]).refine((value) => Number(value) > 0 && Number(value) <= 999999999999.99, {
  message: 'Amount must be greater than zero and within the supported limit.',
});

const createPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  mode: z.enum(['UPI', 'NEFT', 'CHEQUE', 'CASH']),
  amount: amountSchema,
  reference: z.string().trim().max(120).optional().nullable(),
  paidAt: z.coerce.date().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
}).strict();

const dateRangeShape = {
  paymentStatus: z.enum(['UNPAID', 'PARTIALLY_PAID', 'PAID']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
};

function withDateOrder(schema) {
  return schema.strict().refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: '`from` must be earlier than or equal to `to`.',
    path: ['from'],
  });
}

const paymentListQuerySchema = z.object({
  mode: z.enum(['UPI', 'NEFT', 'CHEQUE', 'CASH']).optional(),
  invoiceId: z.string().uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: '`from` must be earlier than or equal to `to`. ',
  path: ['from'],
});

const reconciliationQuerySchema = withDateOrder(z.object({
  ...dateRangeShape,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}));

const reconciliationExportQuerySchema = withDateOrder(z.object(dateRangeShape));

module.exports = {
  createPaymentSchema,
  paymentListQuerySchema,
  reconciliationQuerySchema,
  reconciliationExportQuerySchema,
  paymentIdSchema,
};
