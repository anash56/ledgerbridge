require('dotenv').config();

const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const { getPrismaClient } = require('./database/prisma');
const { loadAuthConfig } = require('./config/auth');
const { createTokenService } = require('./services/token.service');
const { createAuthService } = require('./services/auth.service');
const { createAuthRouter } = require('./routes/auth.routes');
const { createTeamRouter } = require('./routes/team.routes');
const { createTeamService } = require('./services/team.service');
const { createOrderRouter } = require('./routes/order.routes');
const { createOrderService } = require('./services/order.service');
const { createInvoiceRouter } = require('./routes/invoice.routes');
const { createInvoiceService } = require('./services/invoice.service');
const { createPaymentRouter } = require('./routes/payment.routes');
const { createPaymentService } = require('./services/payment.service');
const { createReportingRouter } = require('./routes/reporting.routes');
const { createReportingService } = require('./services/reporting.service');
const { createOrganizationService } = require('./services/organization.service');
const { createOrganizationRouter } = require('./routes/organization.routes');
const { createWhatsAppProvider } = require('./providers/whatsapp');
const { createNotificationService } = require('./services/notification.service');
const { createNotificationRouter } = require('./routes/notification.routes');
const { createAuditService } = require('./services/audit.service');
const { createAuditRouter } = require('./routes/audit.routes');
const { createPlatformService } = require('./services/platform.service');
const { createPlatformRouter } = require('./routes/platform.routes');
const { createWhatsAppWebhookRouter } = require('./routes/whatsapp-webhook.routes');
const { errorHandler } = require('./middlewares/error-handler');

function createApp({ prisma = getPrismaClient(), authConfig = loadAuthConfig(), notificationProvider } = {}) {
  const app = express();
  const tokenService = createTokenService({ config: authConfig });
  const authService = createAuthService({ prisma, tokenService });
  const teamService = createTeamService({ prisma });
  const provider = notificationProvider || createWhatsAppProvider({ config: process.env });
  const notificationService = createNotificationService({ prisma, provider });
  const baseOrderService = createOrderService({ prisma });
  const orderService = {
    ...baseOrderService,
    async createOrder(actor, input) {
      const order = await baseOrderService.createOrder(actor, input);
      try { await notificationService.notifyOrderCreated({ organizationId: actor.organizationId, orderNumber: order.orderNumber, totalAmount: order.totalAmount, currency: order.currency }); }
      catch (error) { console.error('Order notification could not be recorded.', error.message); }
      return order;
    },
    async decideOrder(actor, orderId, decision, reason) {
      const order = await baseOrderService.decideOrder(actor, orderId, decision, reason);
      if (decision === 'APPROVE') {
        try { await notificationService.notifyOrderApproved({ organizationId: actor.organizationId, orderNumber: order.orderNumber, totalAmount: order.totalAmount, currency: order.currency }); }
        catch (error) { console.error('Order approval notification could not be recorded.', error.message); }
      }
      return order;
    },
  };
  const invoiceService = createInvoiceService({ prisma });
  const basePaymentService = createPaymentService({ prisma });
  const paymentService = {
    ...basePaymentService,
    async createPayment(actor, input) {
      const payment = await basePaymentService.createPayment(actor, input);
      try { await notificationService.notifyPaymentRecorded({ organizationId: actor.organizationId, invoiceNumber: payment.invoice.invoiceNumber, amount: payment.amount, currency: payment.invoice.currency, mode: payment.mode, reference: payment.reference }); }
      catch (error) { console.error('Payment notification could not be recorded.', error.message); }
      return payment;
    },
  };
  const reportingService = createReportingService({ prisma });
  const organizationService = createOrganizationService({ prisma });
  const auditService = createAuditService({ prisma });
  const platformService = createPlatformService({ prisma });

  app.disable('x-powered-by');
  app.use(cors({ origin: authConfig.FRONTEND_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '20kb', verify: (req, _res, buffer) => { req.rawBody = Buffer.from(buffer); } }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    try {
      if (typeof prisma.$queryRaw === 'function') {
        await prisma.$queryRaw`SELECT 1`;
      }
      return res.status(200).json({ success: true, data: { status: 'ok', db: 'ok' } });
    } catch (error) {
      console.error('Health check database query failed:', error);
      return res.status(503).json({ success: false, data: { status: 'degraded', db: 'unavailable' } });
    }
  });
  app.use('/api/webhooks/whatsapp', createWhatsAppWebhookRouter({ notificationService, config: process.env }));
  app.use('/api/auth', createAuthRouter({ authService, authConfig }));
  app.use('/api/team', createTeamRouter({ authService, teamService }));
  app.use('/api/orders', createOrderRouter({ authService, orderService }));
  app.use('/api/invoices', createInvoiceRouter({ authService, invoiceService }));
  app.use('/api/payments', createPaymentRouter({ authService, paymentService }));
  app.use('/api/reports', createReportingRouter({ authService, reportingService }));
  app.use('/api/organizations', createOrganizationRouter({ authService, organizationService }));
  app.use('/api/platform', createPlatformRouter({ authService, platformService }));
  app.use('/api/notifications', createNotificationRouter({ authService, notificationService }));
  app.use('/api/audit-logs', createAuditRouter({ authService, auditService }));
  app.use((_req, res) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Resource not found.' } }));
  app.use(errorHandler);

  app.locals.notificationService = notificationService;
  app.locals.startNotificationWorker = (options) => notificationService.startWorker(options);

  return app;
}

module.exports = { createApp };
