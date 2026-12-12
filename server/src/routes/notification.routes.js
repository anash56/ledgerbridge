const express = require('express');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');
const { createNotificationController } = require('../controllers/notification.controller');
function createNotificationRouter({ authService, notificationService }) {
  const router = express.Router();
  router.use(createAuthenticateMiddleware({ authService }));
  const controller = createNotificationController({ notificationService });
  router.get('/capabilities', controller.capabilities);
  router.get('/recipient', controller.recipient);
  router.put('/recipient', controller.setRecipient);
  router.post('/simulator/test', controller.simulatorTest);
  router.post('/:notificationId/simulator-status', controller.simulatorStatus);
  router.post('/:notificationId/retry', controller.retry);
  router.get('/', controller.list);
  router.get('/:notificationId', controller.get);
  return router;
}
module.exports = { createNotificationRouter };
