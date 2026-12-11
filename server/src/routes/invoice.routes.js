const express = require('express');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');
const { createInvoiceController } = require('../controllers/invoice.controller');

function createInvoiceRouter({ authService, invoiceService }) {
  const router = express.Router();
  const authenticate = createAuthenticateMiddleware({ authService });
  const controller = createInvoiceController({ invoiceService });

  router.use(authenticate);
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:invoiceId', controller.get);
  router.patch('/:invoiceId', controller.update);
  router.post('/:invoiceId/approve', controller.approve);

  return router;
}

module.exports = { createInvoiceRouter };
