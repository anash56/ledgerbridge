const express = require('express');
const { createWhatsAppWebhookController } = require('../controllers/whatsapp-webhook.controller');
function createWhatsAppWebhookRouter({ notificationService, config = process.env }) {
  const router = express.Router();
  const controller = createWhatsAppWebhookController({ notificationService, config });
  router.get('/', controller.verify);
  router.post('/', controller.receive);
  return router;
}
module.exports = { createWhatsAppWebhookRouter };
