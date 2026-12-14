const { z } = require('zod');

const platformOrdersQuerySchema = z.object({
  organizationId: z.string().uuid().optional(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'INVOICED', 'CANCELLED']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: '`from` must be earlier than or equal to `to`.',
  path: ['from'],
});

const reconciliationFilterShape = {
  organizationId: z.string().uuid().optional(),
  paymentStatus: z.enum(['UNPAID', 'PARTIALLY_PAID', 'PAID']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  q: z.string().trim().max(120).optional(),
};

const platformReconciliationQuerySchema = z.object({
  ...reconciliationFilterShape,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: '`from` must be earlier than or equal to `to`.',
  path: ['from'],
});

const platformReconciliationExportQuerySchema = z.object(reconciliationFilterShape)
  .strict()
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: '`from` must be earlier than or equal to `to`.',
    path: ['from'],
  });

module.exports = {
  platformOrdersQuerySchema,
  platformReconciliationQuerySchema,
  platformReconciliationExportQuerySchema,
};

