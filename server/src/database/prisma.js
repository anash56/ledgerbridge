const { PrismaClient } = require('@prisma/client');

let prisma;

function resolveRuntimeDatabaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '30');
    }
    if (parsed.hostname.includes('neon.tech') && !parsed.searchParams.has('sslmode')) {
      parsed.searchParams.set('sslmode', 'require');
    }
    if (parsed.hostname.includes('-pooler')) {
      if (!parsed.searchParams.has('pgbouncer')) {
        parsed.searchParams.set('pgbouncer', 'true');
      }
      if (!parsed.searchParams.has('connection_limit')) {
        parsed.searchParams.set('connection_limit', '1');
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function getPrismaClient() {
  if (!prisma) {
    const runtimeUrl = resolveRuntimeDatabaseUrl(process.env.DATABASE_URL);
    prisma = new PrismaClient({
      ...(runtimeUrl ? { datasources: { db: { url: runtimeUrl } } } : {}),
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  return prisma;
}

async function warmUpDatabase(client = getPrismaClient(), { retries = 3, delayMs = 2000, logger = console } = {}) {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const startedAt = Date.now();
    try {
      await client.$queryRaw`SELECT 1`;
      logger.info?.(`Database warm-up succeeded on attempt ${attempt} in ${Date.now() - startedAt}ms.`);
      return true;
    } catch (error) {
      logger.error?.(`Database warm-up attempt ${attempt}/${retries} failed (${Date.now() - startedAt}ms):`, error.message);
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  return false;
}

async function disconnectPrisma() {
  if (prisma) {
    await prisma.$disconnect();
    prisma = undefined;
  }
}

module.exports = { getPrismaClient, disconnectPrisma, warmUpDatabase, resolveRuntimeDatabaseUrl };
