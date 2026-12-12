const express = require('express');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');
const { createPaymentController } = require('../controllers/payment.controller');

function createPaymentRouter({ authService, paymentService }) {
  const router = express.Router();
  const authenticate = createAuthenticateMiddleware({ authService });
  const controller = createPaymentController({ paymentService });

  router.use(authenticate);
  router.get('/reconciliation/export.csv', controller.reconciliationExport);
  router.get('/reconciliation', controller.reconciliation);
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:paymentId', controller.get);

  return router;
}

module.exports = { createPaymentRouter };
