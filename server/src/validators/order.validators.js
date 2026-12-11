const { z } = require('zod');

const orderItemSchema = z.object({
  description: z.string().trim().min(2).max(240),
  quantity: z.coerce.number().finite().positive().max(100000000),
  unitPrice: z.coerce.number().finite().nonnegative().max(100000000000),
}).strict();

const createOrderSchema = z.object({
  items: z.array(orderItemSchema).min(1).max(100),
  taxRate: z.coerce.number().finite().min(0).max(100).default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
}).strict();

const updateOrderSchema = z.object({
  items: z.array(orderItemSchema).min(1).max(100).optional(),
  taxRate: z.coerce.number().finite().min(0).max(100).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field must be provided.');

const orderIdSchema = z.string().uuid();
const orderListQuerySchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'INVOICED', 'CANCELLED']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: '`from` must be earlier than or equal to `to`.',
  path: ['from'],
});

const orderDecisionSchema = z.object({
  reason: z.string().trim().min(2).max(500).optional(),
}).strict();

module.exports = {
  createOrderSchema,
  updateOrderSchema,
  orderIdSchema,
  orderListQuerySchema,
  orderDecisionSchema,
};
