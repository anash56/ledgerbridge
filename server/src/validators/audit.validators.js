const { z } = require('zod');
const auditListQuerySchema = z.object({
  organizationId: z.string().uuid().optional(),
  q: z.string().trim().max(120).optional(),
  action: z.string().trim().min(1).max(100).optional(),
  entityType: z.string().trim().min(1).max(80).optional(),
  entityId: z.string().trim().min(1).max(80).optional(),
  actorId: z.string().uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, { message: '`from` must be earlier than or equal to `to`.', path: ['from'] });
module.exports = { auditListQuerySchema };
