const {
  createPaymentSchema,
  paymentListQuerySchema,
  reconciliationQuerySchema,
  reconciliationExportQuerySchema,
  paymentIdSchema,
} = require('../validators/payment.validators');

function createPaymentController({ paymentService }) {
  async function create(req, res, next) {
    try {
      const input = createPaymentSchema.parse(req.body);
      const payment = await paymentService.createPayment(req.user, input);
      return res.status(201).json({ success: true, data: { payment } });
    } catch (error) { return next(error); }
  }

  async function list(req, res, next) {
    try {
      const filters = paymentListQuerySchema.parse(req.query);
      const result = await paymentService.listPayments(req.user, filters);
      return res.status(200).json({ success: true, data: result });
    } catch (error) { return next(error); }
  }

  async function get(req, res, next) {
    try {
      const paymentId = paymentIdSchema.parse(req.params.paymentId);
      const payment = await paymentService.getPayment(req.user, paymentId);
      return res.status(200).json({ success: true, data: { payment } });
    } catch (error) { return next(error); }
  }

  async function reconciliation(req, res, next) {
    try {
      const filters = reconciliationQuerySchema.parse(req.query);
      const result = await paymentService.getReconciliation(req.user, filters);
      return res.status(200).json({ success: true, data: result });
    } catch (error) { return next(error); }
  }

  async function reconciliationExport(req, res, next) {
    try {
      const filters = reconciliationExportQuerySchema.parse(req.query);
      const { csv, filename } = await paymentService.exportReconciliation(req.user, filters);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(csv);
    } catch (error) { return next(error); }
  }

  return { create, list, get, reconciliation, reconciliationExport };
}

module.exports = { createPaymentController };
