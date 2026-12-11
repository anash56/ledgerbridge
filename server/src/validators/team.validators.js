const { z } = require('zod');

const createTeamMemberSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
}).strict();

const updateTeamMemberSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field must be provided.');

const updatePermissionsSchema = z.object({
  permissions: z.array(z.string().trim().min(1).max(80)).max(50),
}).strict();

const memberIdSchema = z.string().uuid();

module.exports = {
  createTeamMemberSchema,
  updateTeamMemberSchema,
  updatePermissionsSchema,
  memberIdSchema,
};
