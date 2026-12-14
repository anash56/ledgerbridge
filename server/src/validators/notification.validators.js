const { z } = require('zod');

const notificationIdSchema = z.string().uuid();
const notificationListQuerySchema = z.object({
  organizationId: z.string().uuid().optional(),
  status: z.enum(['QUEUED', 'PENDING', 'SIMULATED', 'SENT', 'DELIVERED', 'READ', 'FAILED']).optional(),
  eventType: z.string().trim().min(1).max(80).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, { message: '`from` must be earlier than or equal to `to`.', path: ['from'] });
const setRecipientSchema = z.object({ phoneNumber: z.string().regex(/^\+[1-9]\d{7,14}$/, 'Phone number must be in E.164 format, for example +919876543210.') }).strict();
const simulatorTestSchema = z.object({ message: z.string().trim().min(1).max(1000) }).strict();
const simulatorStatusSchema = z.object({ status: z.enum(['DELIVERED', 'READ', 'FAILED']) }).strict();
module.exports = { notificationIdSchema, notificationListQuerySchema, setRecipientSchema, simulatorTestSchema, simulatorStatusSchema };
