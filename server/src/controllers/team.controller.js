const {
  createTeamMemberSchema,
  updateTeamMemberSchema,
  updatePermissionsSchema,
  memberIdSchema,
} = require('../validators/team.validators');

function createTeamController({ teamService }) {
  async function listMembers(req, res, next) {
    try {
      const members = await teamService.listMembers(req.user);
      return res.status(200).json({ success: true, data: { members } });
    } catch (error) { return next(error); }
  }

  async function createMember(req, res, next) {
    try {
      const input = createTeamMemberSchema.parse(req.body);
      const member = await teamService.createMember(req.user, input);
      return res.status(201).json({ success: true, data: { member } });
    } catch (error) { return next(error); }
  }

  async function updateMember(req, res, next) {
    try {
      const memberId = memberIdSchema.parse(req.params.memberId);
      const input = updateTeamMemberSchema.parse(req.body);
      const member = await teamService.updateMember(req.user, memberId, input);
      return res.status(200).json({ success: true, data: { member } });
    } catch (error) { return next(error); }
  }

  async function replacePermissions(req, res, next) {
    try {
      const memberId = memberIdSchema.parse(req.params.memberId);
      const input = updatePermissionsSchema.parse(req.body);
      const member = await teamService.replacePermissions(req.user, memberId, input.permissions);
      return res.status(200).json({ success: true, data: { member } });
    } catch (error) { return next(error); }
  }

  async function listAvailablePermissions(req, res, next) {
    try {
      const permissions = await teamService.listAvailablePermissions(req.user);
      return res.status(200).json({ success: true, data: { permissions } });
    } catch (error) { return next(error); }
  }

  return { listMembers, createMember, updateMember, replacePermissions, listAvailablePermissions };
}

module.exports = { createTeamController };
