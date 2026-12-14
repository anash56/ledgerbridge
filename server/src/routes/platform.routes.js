const express = require('express');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');
const { requireRole } = require('../middlewares/require-role');
const { createPlatformController } = require('../controllers/platform.controller');

function createPlatformRouter({ authService, platformService }) {
  const router = express.Router();
  const authenticate = createAuthenticateMiddleware({ authService });
  const controller = createPlatformController({ platformService });

  router.use(authenticate, requireRole('PLATFORM_ADMIN'));
  router.get('/orders', controller.listOrders);
  router.get('/reconciliation/export.csv', controller.reconciliationExport);
  router.get('/reconciliation', controller.reconciliation);

  return router;
}

module.exports = { createPlatformRouter };

