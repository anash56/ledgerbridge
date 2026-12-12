const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createWhatsAppWebhookController, safeEqualHex } = require('../src/controllers/whatsapp-webhook.controller');
const { normalizeMetaStatuses } = require('../src/services/notification-delivery');

test('Meta signature validation rejects malformed and tampered signatures', () => {
  const raw = Buffer.from('{"entry":[]}');
  const expected = crypto.createHmac('sha256', 'secret').update(raw).digest('hex');
  assert.equal(safeEqualHex(expected, expected), true);
  assert.equal(safeEqualHex(expected, `${expected.slice(0, 63)}0`), false);
  assert.equal(safeEqualHex(expected, 'sha256=' + expected), false);
  assert.equal(safeEqualHex(expected, ''), false);
});

test('webhook status normalization accepts only statuses for the configured phone number id', () => {
  const payload = { entry: [{ changes: [
    { field: 'messages', value: { metadata: { phone_number_id: 'phone-1' }, statuses: [{ id: 'wamid-1', status: 'delivered' }, { id: 'wamid-invalid', status: 'unknown' }] } },
    { field: 'messages', value: { metadata: { phone_number_id: 'phone-2' }, statuses: [{ id: 'wamid-2', status: 'read' }] } },
    { field: 'other', value: { metadata: { phone_number_id: 'phone-1' }, statuses: [{ id: 'wamid-3', status: 'read' }] } },
  ] }] };
  assert.deepEqual(normalizeMetaStatuses(payload, 'phone-1'), [{ id: 'wamid-1', status: 'delivered' }]);
  assert.deepEqual(normalizeMetaStatuses(payload, undefined), []);
});

test('webhook verifies raw-body HMAC and passes only configured-phone statuses to the notification service', async () => {
  const rawBody = Buffer.from('{"entry":[]}');
  const secret = 'app-secret';
  const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  let receivedStatuses;
  const controller = createWhatsAppWebhookController({
    config: { META_APP_SECRET: secret, META_WHATSAPP_PHONE_NUMBER_ID: 'phone-1' },
    notificationService: { applyMetaStatuses: async (statuses) => { receivedStatuses = statuses; } },
  });
  let responseCode;
  const response = { sendStatus(code) { responseCode = code; return this; } };
  await controller.receive({
    rawBody,
    body: { entry: [{ changes: [
      { field: 'messages', value: { metadata: { phone_number_id: 'phone-1' }, statuses: [{ id: 'wamid-1', status: 'delivered' }] } },
      { field: 'messages', value: { metadata: { phone_number_id: 'wrong-phone' }, statuses: [{ id: 'wamid-2', status: 'read' }] } },
    ] }] },
    get: (name) => name === 'x-hub-signature-256' ? `sha256=${signature}` : undefined,
  }, response, (error) => { throw error; });
  assert.equal(responseCode, 200);
  assert.deepEqual(receivedStatuses, [{ id: 'wamid-1', status: 'delivered' }]);
});

test('webhook rejects an invalid HMAC before applying status updates', async () => {
  const rawBody = Buffer.from('{"entry":[]}');
  let applied = false;
  const controller = createWhatsAppWebhookController({
    config: { META_APP_SECRET: 'app-secret', META_WHATSAPP_PHONE_NUMBER_ID: 'phone-1' },
    notificationService: { applyMetaStatuses: async () => { applied = true; } },
  });
  let responseCode;
  const response = { sendStatus(code) { responseCode = code; return this; } };
  await controller.receive({ rawBody, body: {}, get: () => 'sha256=' + '0'.repeat(64) }, response, (error) => { throw error; });
  assert.equal(responseCode, 401);
  assert.equal(applied, false);
});
