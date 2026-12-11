const { z } = require('zod');

const invoiceIdSchema = z.string().uuid();

const createInvoiceSchema = z.object({
  orderId: z.string().uuid(),
  dueDate: z.coerce.date().optional(),
}).strict();

const updateInvoiceSchema = z.object({
  dueDate: z.union([z.coerce.date(), z.null()]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field must be provided.');

const invoiceListQuerySchema = z.object({
  status: z.enum(['DRAFT', 'APPROVED', 'VOID']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: '`from` must be earlier than or equal to `to`. ',
  path: ['from'],
});

module.exports = { createInvoiceSchema, updateInvoiceSchema, invoiceIdSchema, invoiceListQuerySchema };
