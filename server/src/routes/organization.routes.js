const express = require('express');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');
const { requireRole } = require('../middlewares/require-role');
const { createOrganizationController } = require('../controllers/organization.controller');
function createOrganizationRouter({ authService, organizationService }) {
  const router = express.Router();
  router.use(createAuthenticateMiddleware({ authService }), requireRole('PLATFORM_ADMIN'));
  const controller = createOrganizationController({ organizationService });
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:organizationId', controller.get);
  router.patch('/:organizationId/status', controller.updateStatus);
  router.put('/:organizationId/customer-admin', controller.assignAdmin);
  return router;
}
module.exports = { createOrganizationRouter };
