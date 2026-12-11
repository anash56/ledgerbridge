const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { safeEqualHex } = require('../src/controllers/whatsapp-webhook.controller');
const { createSimulatorProvider } = require('../src/providers/whatsapp/simulator.provider');
const { createMetaProvider } = require('../src/providers/whatsapp/meta.provider');

test('Meta webhook signature comparison accepts the exact HMAC and rejects tampering', () => {
  const body = Buffer.from('{"object":"whatsapp_business_account"}');
  const secret = 'test-app-secret';
  const signature = crypto.createHmac('sha256', secret).update(body).digest('hex');
  const wrong = `${signature.slice(0, -1)}${signature.endsWith('0') ? '1' : '0'}`;
  assert.equal(safeEqualHex(signature, signature), true);
  assert.equal(safeEqualHex(signature, wrong), false);
  assert.equal(safeEqualHex(signature, 'sha256=' + signature), false);
});

test('simulator provider returns a simulated state and a provider message id', async () => {
  const provider = createSimulatorProvider();
  const result = await provider.send({ notification: { recipient: '+919876543210' } });
  assert.equal(provider.name, 'SIMULATOR');
  assert.equal(result.status, 'SIMULATED');
  assert.match(result.providerMessageId, /^sim-/);
});

test('Meta provider sends a template message and returns the Meta message id', async () => {
  let request;
  const provider = createMetaProvider({
    config: { META_WHATSAPP_ACCESS_TOKEN: 'test-token', META_WHATSAPP_PHONE_NUMBER_ID: '12345', META_GRAPH_API_VERSION: 'v26.0' },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ messages: [{ id: 'wamid.test-message' }] }) };
    },
  });
  const result = await provider.send({ notification: {
    recipient: '+919876543210',
    payload: { templateName: 'ledgerbridge_order_update', language: 'en_US', templateParameters: ['Order placed', 'ORD-1', 'INR 100', 'Pending'] },
  } });
  assert.equal(result.status, 'SENT');
  assert.equal(result.providerMessageId, 'wamid.test-message');
  assert.equal(request.url, 'https://graph.facebook.com/v26.0/12345/messages');
  assert.equal(request.options.headers.Authorization, 'Bearer test-token');
  const body = JSON.parse(request.options.body);
  assert.equal(body.to, '919876543210');
  assert.equal(body.template.name, 'ledgerbridge_order_update');
  assert.equal(body.template.components[0].parameters.length, 4);
});
