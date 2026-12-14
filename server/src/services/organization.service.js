const bcrypt = require('bcryptjs');
const { HttpError } = require('../utils/http-error');
const { createAuditMetadata } = require('./audit.service');

function createOrganizationService({ prisma }) {
  function assertPlatformAdmin(actor) {
    if (!actor || actor.role !== 'PLATFORM_ADMIN') {
      throw new HttpError(403, 'Only Platform Admins can manage organizations.', 'FORBIDDEN');
    }
  }

  function slugify(value) {
    return value.toLowerCase().trim().normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '').slice(0, 80);
  }

  async function list(actor, filters) {
    assertPlatformAdmin(actor);
    const where = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.q ? { OR: [
        { name: { contains: filters.q, mode: 'insensitive' } },
        { slug: { contains: filters.q, mode: 'insensitive' } },
        { users: { some: { email: { contains: filters.q, mode: 'insensitive' } } } },
      ] } : {}),
    };
    const [organizations, total] = await prisma.$transaction([
      prisma.organization.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        include: {
          _count: { select: { users: true, orders: true, invoices: true, payments: true } },
          users: {
            where: { role: 'CUSTOMER_ADMIN' },
            select: { id: true, name: true, email: true, status: true },
            take: 1,
            orderBy: { createdAt: 'asc' },
          },
        },
      }),
      prisma.organization.count({ where }),
    ]);
    return {
      organizations: organizations.map((organization) => {
        const { users, ...safeOrganization } = organization;
        return { ...safeOrganization, customerAdmin: users?.[0] || null };
      }),
      pagination: { page: filters.page, limit: filters.limit, total, pages: Math.ceil(total / filters.limit) },
    };
  }

  async function get(actor, id) {
    assertPlatformAdmin(actor);
    const organization = await prisma.organization.findUnique({
      where: { id },
      include: {
        _count: { select: { users: true, orders: true, invoices: true, payments: true, notifications: true } },
        users: {
          where: { role: 'CUSTOMER_ADMIN' },
          select: { id: true, name: true, email: true, status: true, createdAt: true },
          take: 1,
        },
      },
    });
    if (!organization) throw new HttpError(404, 'Organization not found.', 'ORGANIZATION_NOT_FOUND');
    const { users, ...safeOrganization } = organization;
    return { ...safeOrganization, customerAdmin: users?.[0] || null };
  }

  async function create(actor, input) {
    assertPlatformAdmin(actor);
    const slug = slugify(input.slug || input.name);
    if (!slug) throw new HttpError(400, 'Organization name must produce a valid slug.', 'INVALID_ORGANIZATION_SLUG');
    const passwordHash = await bcrypt.hash(input.admin.password, 12);
    try {
      return await prisma.$transaction(async (tx) => {
        const organization = await tx.organization.create({ data: { name: input.name, slug, status: 'ACTIVE' } });
        const admin = await tx.user.create({
          data: {
            organizationId: organization.id,
            name: input.admin.name,
            email: input.admin.email.toLowerCase(),
            passwordHash,
            role: 'CUSTOMER_ADMIN',
            status: 'ACTIVE',
          },
          select: { id: true, name: true, email: true, role: true, status: true },
        });
        await tx.auditLog.create({
          data: {
            organizationId: organization.id,
            actorId: actor.id,
            action: 'ORGANIZATION_CREATED',
            entityType: 'ORGANIZATION',
            entityId: organization.id,
            metadata: createAuditMetadata({
              after: {
                name: organization.name,
                slug,
                status: organization.status,
                customerAdminId: admin.id,
                customerAdminEmail: admin.email,
              },
            }),
          },
        });
        return { ...organization, customerAdmin: admin, _count: { users: 1, orders: 0, invoices: 0, payments: 0 } };
      });
    } catch (error) {
      if (error.code === 'P2002') throw new HttpError(409, 'Organization slug or Customer Admin email already exists.', 'ORGANIZATION_OR_EMAIL_EXISTS');
      throw error;
    }
  }

  async function updateStatus(actor, id, status) {
    assertPlatformAdmin(actor);
    const existing = await prisma.organization.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!existing) throw new HttpError(404, 'Organization not found.', 'ORGANIZATION_NOT_FOUND');
    if (existing.status === 'ARCHIVED' && status !== 'ARCHIVED') {
      throw new HttpError(409, 'Archived organizations cannot be reactivated.', 'ORGANIZATION_ARCHIVED');
    }
    if (existing.status === status) return prisma.organization.findUnique({ where: { id } });
    return prisma.$transaction(async (tx) => {
      const organization = await tx.organization.update({ where: { id }, data: { status } });
      await tx.auditLog.create({
        data: {
          organizationId: id,
          actorId: actor.id,
          action: 'ORGANIZATION_STATUS_UPDATED',
          entityType: 'ORGANIZATION',
          entityId: id,
          metadata: createAuditMetadata({
            before: { status: existing.status },
            after: { status },
          }),
        },
      });
      return organization;
    });
  }

  async function assignCustomerAdmin(actor, organizationId, input) {
    assertPlatformAdmin(actor);
    const organization = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true, status: true } });
    if (!organization) throw new HttpError(404, 'Organization not found.', 'ORGANIZATION_NOT_FOUND');
    if (organization.status !== 'ACTIVE') throw new HttpError(409, 'Activate the organization before assigning an administrator.', 'ORGANIZATION_INACTIVE');

    const email = input.email.toLowerCase();
    const passwordHash = await bcrypt.hash(input.password, 12);
    try {
      return await prisma.$transaction(async (tx) => {
        const existingUser = await tx.user.findUnique({ where: { email }, select: { id: true, organizationId: true, role: true } });
        if (existingUser && existingUser.organizationId !== organizationId) {
          throw new HttpError(409, 'This email already belongs to an account in another organization.', 'EMAIL_ALREADY_EXISTS');
        }

        const previousAdmins = await tx.user.findMany({
          where: { organizationId, role: 'CUSTOMER_ADMIN', ...(existingUser ? { id: { not: existingUser.id } } : {}) },
          select: { id: true },
        });
        if (previousAdmins.length) {
          await tx.user.updateMany({
            where: { id: { in: previousAdmins.map((item) => item.id) } },
            data: { role: 'TEAM_MEMBER', status: 'DISABLED' },
          });
          await tx.authSession.updateMany({
            where: { userId: { in: previousAdmins.map((item) => item.id) }, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }

        const admin = existingUser
          ? await tx.user.update({
            where: { id: existingUser.id },
            data: { name: input.name, passwordHash, role: 'CUSTOMER_ADMIN', status: 'ACTIVE' },
            select: { id: true, name: true, email: true, role: true, status: true },
          })
          : await tx.user.create({
            data: { organizationId, name: input.name, email, passwordHash, role: 'CUSTOMER_ADMIN', status: 'ACTIVE' },
            select: { id: true, name: true, email: true, role: true, status: true },
          });

        if (existingUser?.role === 'TEAM_MEMBER') {
          await tx.userPermission.deleteMany({ where: { userId: existingUser.id } });
        }
        if (existingUser) {
          await tx.authSession.updateMany({ where: { userId: existingUser.id, revokedAt: null }, data: { revokedAt: new Date() } });
        }
        await tx.auditLog.create({
          data: {
            organizationId,
            actorId: actor.id,
            action: 'CUSTOMER_ADMIN_ASSIGNED',
            entityType: 'USER',
            entityId: admin.id,
            metadata: createAuditMetadata({
              before: { replacedAdminIds: previousAdmins.map((item) => item.id) },
              after: { id: admin.id, name: admin.name, email: admin.email, role: admin.role },
            }),
          },
        });
        return admin;
      });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error.code === 'P2002') throw new HttpError(409, 'This email is already assigned to another account.', 'EMAIL_ALREADY_EXISTS');
      throw error;
    }
  }

  return { list, get, create, updateStatus, assignCustomerAdmin };
}

module.exports = { createOrganizationService };
