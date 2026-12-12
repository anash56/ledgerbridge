const { createTeamMemberSchema, updateTeamMemberSchema, updatePermissionsSchema, memberIdSchema } = require('../validators/team.validators');
function createTeamController({ teamService }) {
  async function listMembers(req, res, next) { try { return res.status(200).json({ success: true, data: { members: await teamService.listMembers(req.user) } }); } catch (e) { return next(e); } }
  async function createMember(req, res, next) { try { const member = await teamService.createMember(req.user, createTeamMemberSchema.parse(req.body)); return res.status(201).json({ success: true, data: { member } }); } catch (e) { return next(e); } }
  async function updateMember(req, res, next) { try { const id = memberIdSchema.parse(req.params.memberId); const member = await teamService.updateMember(req.user, id, updateTeamMemberSchema.parse(req.body)); return res.json({ success: true, data: { member } }); } catch (e) { return next(e); } }
  async function replacePermissions(req, res, next) { try { const id = memberIdSchema.parse(req.params.memberId); const input = updatePermissionsSchema.parse(req.body); const member = await teamService.replacePermissions(req.user, id, input.permissions); return res.json({ success: true, data: { member } }); } catch (e) { return next(e); } }
  async function listAvailablePermissions(req, res, next) { try { return res.json({ success: true, data: { permissions: await teamService.listAvailablePermissions(req.user) } }); } catch (e) { return next(e); } }
  return { listMembers, createMember, updateMember, replacePermissions, listAvailablePermissions };
}
module.exports = { createTeamController };
