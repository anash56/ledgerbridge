const express = require('express');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');
const { createReportingController } = require('../controllers/reporting.controller');

function createReportingRouter({ authService, reportingService }) {
  const router = express.Router();
  const authenticate = createAuthenticateMiddleware({ authService });
  const controller = createReportingController({ reportingService });
  router.use(authenticate);
  router.get('/dashboard', controller.dashboard);
  router.get('/analytics', controller.analytics);
  router.get('/users', controller.users);
  router.get('/transactions', controller.search);
  router.get('/transactions/export.csv', controller.exportCsv);
  return router;
}

module.exports = { createReportingRouter };
