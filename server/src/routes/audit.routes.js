const express = require('express');
const { createAuthenticateMiddleware } = require('../middlewares/authenticate');
const { createAuditController } = require('../controllers/audit.controller');
function createAuditRouter({ authService, auditService }) {
  const router = express.Router();
  router.use(createAuthenticateMiddleware({ authService }));
  router.get('/', createAuditController({ auditService }).list);
  return router;
}
module.exports = { createAuditRouter };
