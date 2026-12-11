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
const { errorHandler } = require('./middlewares/error-handler');

function createApp({ prisma = getPrismaClient(), authConfig = loadAuthConfig() } = {}) {
  const app = express();
  const tokenService = createTokenService({ config: authConfig });
  const authService = createAuthService({ prisma, tokenService });
  const teamService = createTeamService({ prisma });
  const orderService = createOrderService({ prisma });
  const invoiceService = createInvoiceService({ prisma });
  const paymentService = createPaymentService({ prisma });
  const reportingService = createReportingService({ prisma });

  app.disable('x-powered-by');
  app.use(cors({ origin: authConfig.FRONTEND_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '20kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.status(200).json({ success: true, data: { status: 'ok' } }));
  app.use('/api/auth', createAuthRouter({ authService, authConfig }));
  app.use('/api/team', createTeamRouter({ authService, teamService }));
  app.use('/api/orders', createOrderRouter({ authService, orderService }));
  app.use('/api/invoices', createInvoiceRouter({ authService, invoiceService }));
  app.use('/api/payments', createPaymentRouter({ authService, paymentService }));
  app.use('/api/reports', createReportingRouter({ authService, reportingService }));
  app.use((_req, res) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Resource not found.' } }));
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
