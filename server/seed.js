require('dotenv').config();

const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { getPrismaClient, disconnectPrisma } = require('./src/database/prisma');

const PERMISSIONS = [
  ['ORDER_CREATE', 'Create orders'],
  ['ORDER_VIEW', 'View orders'],
  ['ORDER_APPROVE', 'Approve or reject orders'],
  ['INVOICE_CREATE', 'Create invoices from approved orders'],
  ['INVOICE_VIEW', 'View invoices'],
  ['INVOICE_APPROVE', 'Approve invoices'],
  ['PAYMENT_RECORD', 'Record payments'],
  ['PAYMENT_VIEW', 'View payments and reconciliation'],
  ['TEAM_MANAGE', 'Manage organization team members'],
  ['PERMISSION_MANAGE', 'Assign team member permissions'],
];

async function seed() {
  const seedConfig = z.object({
    SEED_ADMIN_NAME: z.string().trim().min(2).max(120).default('Platform Administrator'),
    SEED_ADMIN_EMAIL: z.string().trim().email().max(254),
    SEED_ADMIN_PASSWORD: z.string().min(12),
  }).parse(process.env);
  const prisma = getPrismaClient();

  // Hash outside the transaction so it does not use up the transaction time.
  const passwordHash = await bcrypt.hash(seedConfig.SEED_ADMIN_PASSWORD, 12);
  const adminEmail = seedConfig.SEED_ADMIN_EMAIL.toLowerCase();

  await prisma.$transaction(
    async (tx) => {
      // Run sequentially: more reliable than Promise.all on a remote database.
      for (const [code, description] of PERMISSIONS) {
        await tx.permission.upsert({
          where: { code },
          update: { description },
          create: { code, description },
        });
      }
      console.info(`Permissions seeded: ${PERMISSIONS.length}`);

      await tx.user.upsert({
        where: { email: adminEmail },
        update: {
          name: seedConfig.SEED_ADMIN_NAME,
          role: 'PLATFORM_ADMIN',
          status: 'ACTIVE',
          organizationId: null,
        },
        create: {
          name: seedConfig.SEED_ADMIN_NAME,
          email: adminEmail,
          passwordHash,
          role: 'PLATFORM_ADMIN',
          status: 'ACTIVE',
        },
      });
      console.info(`Platform Admin seeded: ${adminEmail}`);
    },
    {
      maxWait: 20000, // time allowed to get a connection from Neon
      timeout: 60000, // total time the transaction may run
    },
  );

  console.info(`Seed completed: ${PERMISSIONS.length} permissions and one Platform Admin are ready.`);
}

seed()
  .catch((error) => {
    console.error('Database seed failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });