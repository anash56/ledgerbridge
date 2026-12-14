require('dotenv').config();

const { createApp } = require('./app');
const { disconnectPrisma, getPrismaClient, warmUpDatabase } = require('./database/prisma');
const { loadAuthConfig } = require('./config/auth');

const port = Number(process.env.PORT || 5000);
const app = createApp();
const notificationWorker = app.locals.startNotificationWorker?.();
const server = app.listen(port, () => {
  console.info(`LedgerBridge API listening on port ${port}`);
  warmUpDatabase(getPrismaClient()).catch((error) => {
    console.error('Database startup warm-up failed:', error);
  });
});

async function shutdown(signal) {
  console.info(`${signal} received. Shutting down LedgerBridge API.`);
  notificationWorker?.stop();
  server.close(async () => {
    await disconnectPrisma();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
