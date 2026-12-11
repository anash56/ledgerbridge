const crypto = require('node:crypto');

function safeEqualHex(expected, received) {
  if (typeof received !== 'string' || !/^[a-f0-9]{64}$/i.test(received)) return false;
  const left = Buffer.from(expected, 'hex');
  const right = Buffer.from(received, 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function createWhatsAppWebhookController({ notificationService, config = process.env }) {
  function verify(req, res) {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && token && token === config.META_WEBHOOK_VERIFY_TOKEN && challenge) return res.status(200).type('text/plain').send(challenge);
    return res.sendStatus(403);
  }

  async function receive(req, res, next) {
    try {
      const appSecret = config.META_APP_SECRET;
      const signature = req.get('x-hub-signature-256') || '';
      if (!appSecret || !Buffer.isBuffer(req.rawBody) || !signature.startsWith('sha256=')) return res.sendStatus(401);
      const expected = crypto.createHmac('sha256', appSecret).update(req.rawBody).digest('hex');
      if (!safeEqualHex(expected, signature.slice(7))) return res.sendStatus(401);
      const statuses = [];
      for (const entry of req.body?.entry || []) {
        for (const change of entry?.changes || []) {
          if (change?.field === 'messages' && Array.isArray(change?.value?.statuses)) {
            const configuredPhoneId = config.META_WHATSAPP_PHONE_NUMBER_ID;
            const webhookPhoneId = change?.value?.metadata?.phone_number_id;
            if (!configuredPhoneId || webhookPhoneId === configuredPhoneId) statuses.push(...change.value.statuses);
          }
        }
      }
      await notificationService.applyMetaStatuses(statuses);
      return res.sendStatus(200);
    } catch (error) { return next(error); }
  }
  return { verify, receive };
}
module.exports = { createWhatsAppWebhookController, safeEqualHex };
