const express = require('express');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');
const { requireRole } = require('../middlewares/require-role');
const { createTeamController } = require('../controllers/team.controller');

function createTeamRouter({ authService, teamService }) {
  const router = express.Router();
  const authenticate = createAuthenticateMiddleware({ authService });
  const customerAdminOnly = requireRole('CUSTOMER_ADMIN');
  const controller = createTeamController({ teamService });

  router.use(authenticate, customerAdminOnly);
  router.get('/permissions', controller.listAvailablePermissions);
  router.get('/members', controller.listMembers);
  router.post('/members', controller.createMember);
  router.patch('/members/:memberId', controller.updateMember);
  router.put('/members/:memberId/permissions', controller.replacePermissions);

  return router;
}

module.exports = { createTeamRouter };
