const { z } = require('zod');

const dashboardQuerySchema = z.object({
  organizationId: z.string().uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, { message: '`from` must be earlier than or equal to `to`.', path: ['from'] });

const searchQuerySchema = dashboardQuerySchema.extend({
  userId: z.string().uuid().optional(),
  q: z.string().trim().max(120).optional(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'INVOICED', 'CANCELLED']).optional(),
  invoiceStatus: z.enum(['DRAFT', 'APPROVED', 'VOID']).optional(),
  mode: z.enum(['UPI', 'NEFT', 'CHEQUE', 'CASH']).optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(100),
}).strict();

const usersQuerySchema = z.object({
  organizationId: z.string().uuid().optional(),
}).strict();

function createReportingController({ reportingService }) {
  async function dashboard(req, res, next) {
    try {
      const filters = dashboardQuerySchema.parse(req.query);
      const data = await reportingService.getDashboard(req.user, filters);
      return res.status(200).json({ success: true, data });
    } catch (error) { return next(error); }
  }

  async function analytics(req, res, next) {
    try {
      const filters = dashboardQuerySchema.parse(req.query);
      const data = await reportingService.getAnalytics(req.user, filters);
      return res.status(200).json({ success: true, data });
    } catch (error) { return next(error); }
  }

  async function search(req, res, next) {
    try {
      const filters = searchQuerySchema.parse(req.query);
      const data = await reportingService.searchTransactions(req.user, filters);
      return res.status(200).json({ success: true, data });
    } catch (error) { return next(error); }
  }

  async function exportCsv(req, res, next) {
    try {
      const filters = searchQuerySchema.parse(req.query);
      const { csv, filename } = await reportingService.exportTransactions(req.user, filters);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(csv);
    } catch (error) { return next(error); }
  }

  async function users(req, res, next) {
    try {
      const filters = usersQuerySchema.parse(req.query);
      const data = await reportingService.listOrganizationUsers(req.user, filters);
      return res.status(200).json({ success: true, data });
    } catch (error) { return next(error); }
  }

  return { dashboard, analytics, search, exportCsv, users };
}

module.exports = { createReportingController };
