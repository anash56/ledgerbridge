const express = require('express');
const { createAuthController } = require('../controllers/auth.controller');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');

function createAuthRouter({ authService, authConfig }) {
  const router = express.Router();
  const controller = createAuthController({ authService, authConfig });
  const authenticate = createAuthenticateMiddleware({ authService });

  router.post('/login', controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/me', authenticate, controller.me);
  router.patch('/profile', authenticate, controller.updateProfile);
  router.post('/password', authenticate, controller.changePassword);

  return router;
}

module.exports = { createAuthRouter };
