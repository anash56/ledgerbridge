const { HttpError } = require('../utils/http-error');

function createAuditService({ prisma }) {
  async function list(actor, filters) {
    if (!actor || !['PLATFORM_ADMIN', 'CUSTOMER_ADMIN'].includes(actor.role)) throw new HttpError(403, 'Only Platform Admins and Customer Admins can view audit history.', 'FORBIDDEN');
    const where = {};
    if (actor.role === 'CUSTOMER_ADMIN') {
      if (!actor.organizationId) throw new HttpError(403, 'An organization is required.', 'ORGANIZATION_REQUIRED');
      where.organizationId = actor.organizationId;
    }
    else if (filters.organizationId) where.organizationId = filters.organizationId;
    if (filters.q) {
      where.OR = [
        { action: { contains: filters.q, mode: 'insensitive' } },
        { entityType: { contains: filters.q, mode: 'insensitive' } },
        { entityId: { contains: filters.q, mode: 'insensitive' } },
        { actor: { name: { contains: filters.q, mode: 'insensitive' } } },
        { actor: { email: { contains: filters.q, mode: 'insensitive' } } },
        { organization: { name: { contains: filters.q, mode: 'insensitive' } } },
        { organization: { slug: { contains: filters.q, mode: 'insensitive' } } },
      ];
    }
    if (filters.action) where.action = filters.action;
    if (filters.entityType) where.entityType = filters.entityType;
    if (filters.entityId) where.entityId = filters.entityId;
    if (filters.actorId) where.actorId = filters.actorId;
    if (filters.from || filters.to) {
      where.createdAt = {};
      if (filters.from) where.createdAt.gte = filters.from;
      if (filters.to) { const end = new Date(filters.to); end.setUTCHours(23, 59, 59, 999); where.createdAt.lte = end; }
    }
    const [logs, total] = await prisma.$transaction([
      prisma.auditLog.findMany({ where, include: { actor: { select: { id: true, name: true, email: true } }, organization: { select: { id: true, name: true, slug: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (filters.page - 1) * filters.limit, take: filters.limit }),
      prisma.auditLog.count({ where }),
    ]);
    return { auditLogs: logs, pagination: { page: filters.page, limit: filters.limit, total, pages: Math.ceil(total / filters.limit) } };
  }
  return { list };
}

module.exports = { createAuditService };
