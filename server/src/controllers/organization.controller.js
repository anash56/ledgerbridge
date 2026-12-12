const { z } = require('zod');

const idSchema = z.string().uuid();
const adminSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
}).strict();
const listSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
const createSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(80).regex(/^[a-zA-Z0-9-]+$/).optional(),
  admin: adminSchema,
}).strict();
const statusSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']) }).strict();

function createOrganizationController({ organizationService }) {
  async function list(req, res, next) {
    try { return res.json({ success: true, data: await organizationService.list(req.user, listSchema.parse(req.query)) }); }
    catch (error) { return next(error); }
  }
  async function get(req, res, next) {
    try { return res.json({ success: true, data: { organization: await organizationService.get(req.user, idSchema.parse(req.params.organizationId)) } }); }
    catch (error) { return next(error); }
  }
  async function create(req, res, next) {
    try { return res.status(201).json({ success: true, data: { organization: await organizationService.create(req.user, createSchema.parse(req.body)) } }); }
    catch (error) { return next(error); }
  }
  async function updateStatus(req, res, next) {
    try {
      const input = statusSchema.parse(req.body);
      const organization = await organizationService.updateStatus(req.user, idSchema.parse(req.params.organizationId), input.status);
      return res.json({ success: true, data: { organization } });
    } catch (error) { return next(error); }
  }
  async function assignAdmin(req, res, next) {
    try {
      const customerAdmin = await organizationService.assignCustomerAdmin(req.user, idSchema.parse(req.params.organizationId), adminSchema.parse(req.body));
      return res.json({ success: true, data: { customerAdmin } });
    } catch (error) { return next(error); }
  }
  return { list, get, create, updateStatus, assignAdmin };
}
module.exports = { createOrganizationController };
