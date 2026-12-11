const { randomUUID } = require('node:crypto');

function createSimulatorProvider() {
  return {
    name: 'SIMULATOR',
    async send({ notification }) {
      return {
        providerMessageId: `sim-${randomUUID()}`,
        status: 'SIMULATED',
      };
    },
  };
}

module.exports = { createSimulatorProvider };
