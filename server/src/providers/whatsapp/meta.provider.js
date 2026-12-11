function createMetaProvider({ config = process.env, fetchImpl = global.fetch } = {}) {
  return {
    name: 'META',
    async send({ notification }) {
      const accessToken = config.META_WHATSAPP_ACCESS_TOKEN;
      const phoneNumberId = config.META_WHATSAPP_PHONE_NUMBER_ID;
      const apiVersion = config.META_GRAPH_API_VERSION || 'v26.0';
      if (!accessToken || !phoneNumberId) {
        throw new Error('Meta WhatsApp credentials are not configured.');
      }
      if (typeof fetchImpl !== 'function') {
        throw new Error('This Node.js runtime does not provide fetch().');
      }

      const payload = notification.payload || {};
      const templateName = payload.templateName;
      const parameters = Array.isArray(payload.templateParameters) ? payload.templateParameters : [];
      if (!templateName) throw new Error('A WhatsApp template name is required for Meta delivery.');

      const body = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: notification.recipient.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: templateName,
          language: { code: payload.language || config.META_WHATSAPP_TEMPLATE_LANGUAGE || 'en_US' },
          components: parameters.length ? [{
            type: 'body',
            parameters: parameters.map((text) => ({ type: 'text', text: String(text).slice(0, 1024) })),
          }] : [],
        },
      };

      const response = await fetchImpl(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = result?.error?.message || `Meta API returned HTTP ${response.status}.`;
        throw new Error(detail);
      }
      const providerMessageId = result?.messages?.[0]?.id;
      if (!providerMessageId) throw new Error('Meta accepted the request but did not return a message ID.');
      return { providerMessageId, status: 'SENT' };
    },
  };
}

module.exports = { createMetaProvider };
