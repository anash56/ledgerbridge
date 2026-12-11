const bcrypt = require('bcryptjs');
const { HttpError } = require('../utils/http-error');

const ASSIGNABLE_PERMISSIONS = Object.freeze([
  'ORDER_CREATE',
  'ORDER_VIEW',
  'ORDER_APPROVE',
  'INVOICE_CREATE',
  'INVOICE_VIEW',
  'INVOICE_APPROVE',
  'PAYMENT_RECORD',
  'PAYMENT_VIEW',
]);

function createTeamService({ prisma, clock = () => new Date() }) {
  function assertCustomerAdmin(actor) {
    if (!actor || actor.role !== 'CUSTOMER_ADMIN' || !actor.organizationId) {
      throw new HttpError(403, 'Only a Customer Admin can manage this team.', 'FORBIDDEN');
    }
  }

  function publicMember(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      status: user.status,
      role: user.role,
      organizationId: user.organizationId,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      permissions: (user.permissions || []).map((entry) => ({
        code: entry.permission.code,
        description: entry.permission.description,
        grantedAt: entry.createdAt,
        grantedById: entry.grantedById,
      })),
    };
  }

  async function listMembers(actor) {
    assertCustomerAdmin(actor);
    const users = await prisma.user.findMany({
      where: { organizationId: actor.organizationId, role: 'TEAM_MEMBER' },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: { permissions: { include: { permission: true }, orderBy: { createdAt: 'asc' } } },
    });
    return users.map(publicMember);
  }

  async function createMember(actor, input) {
    assertCustomerAdmin(actor);
    const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (existing) throw new HttpError(409, 'An account with this email already exists.', 'EMAIL_ALREADY_EXISTS');

    const passwordHash = await bcrypt.hash(input.password, 12);
    try {
      const member = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            name: input.name,
            email: input.email,
            passwordHash,
            role: 'TEAM_MEMBER',
            status: 'ACTIVE',
            organizationId: actor.organizationId,
          },
          include: { permissions: { include: { permission: true } } },
        });

        await tx.auditLog.create({
          data: {
            organizationId: actor.organizationId,
            actorId: actor.id,
            action: 'TEAM_MEMBER_CREATED',
            entityType: 'USER',
            entityId: created.id,
            metadata: { email: created.email, role: created.role },
          },
        });
        return created;
      });
      return publicMember(member);
    } catch (error) {
      if (error.code === 'P2002') throw new HttpError(409, 'An account with this email already exists.', 'EMAIL_ALREADY_EXISTS');
      throw error;
    }
  }

  async function getTeamMember(actor, memberId) {
    assertCustomerAdmin(actor);
    const member = await prisma.user.findFirst({
      where: { id: memberId, organizationId: actor.organizationId, role: 'TEAM_MEMBER' },
      include: { permissions: { include: { permission: true }, orderBy: { createdAt: 'asc' } } },
    });
    if (!member) throw new HttpError(404, 'Team member not found.', 'TEAM_MEMBER_NOT_FOUND');
    return member;
  }

  async function updateMember(actor, memberId, input) {
    const member = await getTeamMember(actor, memberId);
    if (input.status === 'DISABLED' && member.id === actor.id) {
      throw new HttpError(400, 'You cannot disable your own account.', 'SELF_DEACTIVATION_NOT_ALLOWED');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.user.update({
        where: { id: member.id },
        data: input,
        include: { permissions: { include: { permission: true }, orderBy: { createdAt: 'asc' } } },
      });

      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorId: actor.id,
          action: 'TEAM_MEMBER_UPDATED',
          entityType: 'USER',
          entityId: member.id,
          metadata: input,
        },
      });
      return changed;
    });
    return publicMember(updated);
  }

  async function replacePermissions(actor, memberId, requestedCodes) {
    const member = await getTeamMember(actor, memberId);
    const uniqueCodes = [...new Set(requestedCodes)];

    const invalidCodes = uniqueCodes.filter((code) => !ASSIGNABLE_PERMISSIONS.includes(code));
    if (invalidCodes.length) {
      throw new HttpError(400, `Unsupported permissions: ${invalidCodes.join(', ')}`, 'INVALID_PERMISSION');
    }

    const permissionRows = await prisma.permission.findMany({
      where: { code: { in: uniqueCodes } },
      select: { id: true, code: true },
    });
    if (permissionRows.length !== uniqueCodes.length) {
      throw new HttpError(400, 'One or more permissions are not configured. Run the database seed.', 'PERMISSIONS_NOT_CONFIGURED');
    }

    const before = (member.permissions || []).map((entry) => entry.permission.code).sort();
    const after = [...uniqueCodes].sort();

    await prisma.$transaction(async (tx) => {
      await tx.userPermission.deleteMany({ where: { userId: member.id } });
      if (permissionRows.length) {
        await tx.userPermission.createMany({
          data: permissionRows.map((permission) => ({
            userId: member.id,
            permissionId: permission.id,
            grantedById: actor.id,
          })),
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorId: actor.id,
          action: 'TEAM_PERMISSIONS_REPLACED',
          entityType: 'USER',
          entityId: member.id,
          metadata: { before, after },
        },
      });
    });

    const updated = await prisma.user.findUnique({
      where: { id: member.id },
      include: { permissions: { include: { permission: true }, orderBy: { createdAt: 'asc' } } },
    });
    return publicMember(updated);
  }

  async function listAvailablePermissions(actor) {
    assertCustomerAdmin(actor);
    const permissions = await prisma.permission.findMany({
      where: { code: { in: ASSIGNABLE_PERMISSIONS } },
      orderBy: { code: 'asc' },
    });
    return permissions.map(({ code, description }) => ({ code, description }));
  }

  return {
    listMembers,
    createMember,
    updateMember,
    replacePermissions,
    listAvailablePermissions,
  };
}

module.exports = { createTeamService, ASSIGNABLE_PERMISSIONS };
