const {
  createInvoiceSchema,
  updateInvoiceSchema,
  invoiceIdSchema,
  invoiceListQuerySchema,
} = require('../validators/invoice.validators');

function createInvoiceController({ invoiceService }) {
  async function create(req, res, next) {
    try {
      const input = createInvoiceSchema.parse(req.body);
      const invoice = await invoiceService.createInvoice(req.user, input);
      return res.status(201).json({ success: true, data: { invoice } });
    } catch (error) { return next(error); }
  }

  async function list(req, res, next) {
    try {
      const filters = invoiceListQuerySchema.parse(req.query);
      const result = await invoiceService.listInvoices(req.user, filters);
      return res.status(200).json({ success: true, data: result });
    } catch (error) { return next(error); }
  }

  async function get(req, res, next) {
    try {
      const invoiceId = invoiceIdSchema.parse(req.params.invoiceId);
      const invoice = await invoiceService.getInvoice(req.user, invoiceId);
      return res.status(200).json({ success: true, data: { invoice } });
    } catch (error) { return next(error); }
  }

  async function update(req, res, next) {
    try {
      const invoiceId = invoiceIdSchema.parse(req.params.invoiceId);
      const input = updateInvoiceSchema.parse(req.body);
      const invoice = await invoiceService.updateInvoice(req.user, invoiceId, input);
      return res.status(200).json({ success: true, data: { invoice } });
    } catch (error) { return next(error); }
  }

  async function approve(req, res, next) {
    try {
      const invoiceId = invoiceIdSchema.parse(req.params.invoiceId);
      const invoice = await invoiceService.approveInvoice(req.user, invoiceId);
      return res.status(200).json({ success: true, data: { invoice } });
    } catch (error) { return next(error); }
  }

  return { create, list, get, update, approve };
}

module.exports = { createInvoiceController };
