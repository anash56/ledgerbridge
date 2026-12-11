require('dotenv').config();

const { createApp } = require('./app');
const { disconnectPrisma } = require('./database/prisma');
const { loadAuthConfig } = require('./config/auth');

const port = Number(process.env.PORT || 5000);
const app = createApp();
const server = app.listen(port, () => {
  console.info(`LedgerBridge API listening on port ${port}`);
});

async function shutdown(signal) {
  console.info(`${signal} received. Shutting down LedgerBridge API.`);
  server.close(async () => {
    await disconnectPrisma();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
