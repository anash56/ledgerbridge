const { createSimulatorProvider } = require('./simulator.provider');
const { createMetaProvider } = require('./meta.provider');

function createWhatsAppProvider({ config = process.env } = {}) {
  const provider = String(config.NOTIFICATION_PROVIDER || 'SIMULATOR').toUpperCase();
  if (provider === 'SIMULATOR') return createSimulatorProvider();
  if (provider === 'META') return createMetaProvider({ config });
  throw new Error('NOTIFICATION_PROVIDER must be SIMULATOR or META.');
}

module.exports = { createWhatsAppProvider };
