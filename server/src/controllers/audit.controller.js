const { auditListQuerySchema } = require('../validators/audit.validators');
function createAuditController({ auditService }) {
  async function list(req, res, next) {
    try { const filters = auditListQuerySchema.parse(req.query); const result = await auditService.list(req.user, filters); return res.status(200).json({ success: true, data: result }); }
    catch (error) { return next(error); }
  }
  return { list };
}
module.exports = { createAuditController };
