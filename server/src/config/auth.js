const { z } = require('zod');

const authEnvironmentSchema = z.object({
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must contain at least 32 characters'),
  ACCESS_TOKEN_TTL: z.string().default('10m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().optional(),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5173'),
});

function loadAuthConfig(source = process.env) {
  const parsed = authEnvironmentSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n');
    throw new Error(`Invalid authentication configuration:\n${details}`);
  }
  return Object.freeze(parsed.data);
}

module.exports = { loadAuthConfig };
