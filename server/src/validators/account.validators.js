const { z } = require('zod');
const updateProfileSchema = z.object({ name: z.string().trim().min(2).max(120) }).strict();
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(12).max(128),
}).strict();
module.exports = { updateProfileSchema, changePasswordSchema };
