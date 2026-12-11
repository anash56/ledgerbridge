const express = require('express');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');
const { createOrderController } = require('../controllers/order.controller');

function createOrderRouter({ authService, orderService }) {
  const router = express.Router();
  const authenticate = createAuthenticateMiddleware({ authService });
  const controller = createOrderController({ orderService });

  router.use(authenticate);
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:orderId', controller.get);
  router.patch('/:orderId', controller.update);
  router.post('/:orderId/approve', controller.approve);
  router.post('/:orderId/reject', controller.reject);

  return router;
}

module.exports = { createOrderRouter };
