const {
  platformOrdersQuerySchema,
  platformReconciliationQuerySchema,
  platformReconciliationExportQuerySchema,
} = require('../validators/platform.validators');

function createPlatformController({ platformService }) {
  async function listOrders(req, res, next) {
    try {
      const filters = platformOrdersQuerySchema.parse(req.query);
      const data = await platformService.listOrders(req.user, filters);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  }

  async function reconciliation(req, res, next) {
    try {
      const filters = platformReconciliationQuerySchema.parse(req.query);
      const data = await platformService.getReconciliation(req.user, filters);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  }

  async function reconciliationExport(req, res, next) {
    try {
      const filters = platformReconciliationExportQuerySchema.parse(req.query);
      const { csv, filename } = await platformService.exportReconciliation(req.user, filters);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(csv);
    } catch (error) {
      return next(error);
    }
  }

  return { listOrders, reconciliation, reconciliationExport };
}

module.exports = { createPlatformController };

