const bcrypt = require('bcryptjs');
const { HttpError } = require('../utils/http-error');
const { createTokenService } = require('./token.service');

function createAuthService({ prisma, tokenService = createTokenService(), clock = () => new Date() }) {
  function publicUser(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      organizationId: user.organizationId,
      organization: user.organization ? { id: user.organization.id, name: user.organization.name, slug: user.organization.slug, status: user.organization.status } : null,
      permissions: user.permissions.map((entry) => entry.permission.code),
    };
  }

  async function findActiveUserByEmail(email) {
    return prisma.user.findUnique({
      where: { email },
      include: { organization: true, permissions: { include: { permission: true } } },
    });
  }

  async function issueSession(user, metadata = {}) {
    const refreshToken = tokenService.createRefreshToken();
    const refreshTokenHash = tokenService.hashRefreshToken(refreshToken);
    const expiresAt = tokenService.refreshExpiry();

    const session = await prisma.authSession.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        expiresAt,
        userAgent: metadata.userAgent ? metadata.userAgent.slice(0, 500) : null,
        ipAddress: metadata.ipAddress ? metadata.ipAddress.slice(0, 64) : null,
      },
    });

    return {
      user: publicUser(user),
      accessToken: tokenService.createAccessToken(user, session.id),
      refreshToken,
      refreshMaxAgeMs: Math.max(0, expiresAt.getTime() - clock().getTime()),
    };
  }

  async function login({ email, password }, metadata) {
    const user = await findActiveUserByEmail(email);
    const passwordMatches = user ? await bcrypt.compare(password, user.passwordHash) : false;

    if (!user || !passwordMatches || user.status !== 'ACTIVE') {
      throw new HttpError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
    }
    if (user.organization && user.organization.status !== 'ACTIVE') {
      throw new HttpError(403, 'This organization is not active.', 'ORGANIZATION_INACTIVE');
    }
    if (user.role !== 'PLATFORM_ADMIN' && !user.organizationId) {
      throw new HttpError(403, 'User is not assigned to an organization.', 'ORGANIZATION_REQUIRED');
    }

    const [, session] = await Promise.all([
      prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: clock() } }),
      issueSession(user, metadata),
    ]);
    return session;
  }

  async function authenticateAccessToken(token) {
    let claims;
    try {
      claims = tokenService.verifyAccessToken(token);
    } catch (_error) {
      throw new HttpError(401, 'Authentication required.', 'AUTHENTICATION_REQUIRED');
    }

    if (!claims.sub || !claims.sid) {
      throw new HttpError(401, 'Authentication required.', 'AUTHENTICATION_REQUIRED');
    }

    const session = await prisma.authSession.findFirst({
      where: {
        id: claims.sid,
        userId: claims.sub,
        revokedAt: null,
        expiresAt: { gt: clock() },
      },
      include: {
        user: {
          include: { organization: true, permissions: { include: { permission: true } } },
        },
      },
    });

    if (!session || session.user.status !== 'ACTIVE') {
      throw new HttpError(401, 'Session is no longer valid.', 'SESSION_INVALID');
    }
    if (session.user.role !== 'PLATFORM_ADMIN' && !session.user.organizationId) {
      throw new HttpError(403, 'User is not assigned to an organization.', 'ORGANIZATION_REQUIRED');
    }
    if (session.user.organization && session.user.organization.status !== 'ACTIVE') {
      throw new HttpError(403, 'This organization is not active.', 'ORGANIZATION_INACTIVE');
    }

    return { user: publicUser(session.user), sessionId: session.id };
  }

  async function refresh(refreshToken, metadata) {
    if (!refreshToken || typeof refreshToken !== 'string') {
      throw new HttpError(401, 'Refresh session is invalid.', 'SESSION_INVALID');
    }

    const hash = tokenService.hashRefreshToken(refreshToken);
    const existing = await prisma.authSession.findFirst({
      where: { refreshTokenHash: hash, revokedAt: null, expiresAt: { gt: clock() } },
      include: { user: { include: { organization: true, permissions: { include: { permission: true } } } } },
    });

    if (!existing || existing.user.status !== 'ACTIVE') {
      throw new HttpError(401, 'Refresh session is invalid.', 'SESSION_INVALID');
    }
    if (existing.user.role !== 'PLATFORM_ADMIN' && !existing.user.organizationId) {
      throw new HttpError(403, 'User is not assigned to an organization.', 'ORGANIZATION_REQUIRED');
    }
    if (existing.user.organization && existing.user.organization.status !== 'ACTIVE') {
      throw new HttpError(403, 'This organization is not active.', 'ORGANIZATION_INACTIVE');
    }

    const nextRefreshToken = tokenService.createRefreshToken();
    const nextHash = tokenService.hashRefreshToken(nextRefreshToken);
    const expiresAt = tokenService.refreshExpiry();
    const updated = await prisma.authSession.updateMany({
      where: { id: existing.id, refreshTokenHash: hash, revokedAt: null, expiresAt: { gt: clock() } },
      data: { refreshTokenHash: nextHash, expiresAt, lastUsedAt: clock(), userAgent: metadata.userAgent ? metadata.userAgent.slice(0, 500) : existing.userAgent, ipAddress: metadata.ipAddress ? metadata.ipAddress.slice(0, 64) : existing.ipAddress },
    });

    if (updated.count !== 1) {
      throw new HttpError(401, 'Refresh session has already been used.', 'SESSION_INVALID');
    }

    return {
      user: publicUser(existing.user),
      accessToken: tokenService.createAccessToken(existing.user, existing.id),
      refreshToken: nextRefreshToken,
      refreshMaxAgeMs: Math.max(0, expiresAt.getTime() - clock().getTime()),
    };
  }

  async function logout({ sessionId, refreshToken }) {
    if (sessionId) {
      await prisma.authSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: clock() } });
      return;
    }
    if (refreshToken && typeof refreshToken === 'string') {
      const hash = tokenService.hashRefreshToken(refreshToken);
      await prisma.authSession.updateMany({ where: { refreshTokenHash: hash, revokedAt: null }, data: { revokedAt: clock() } });
    }
  }

  async function updateProfile(actor, input) {
    if (!actor?.id) throw new HttpError(401, 'Authentication required.', 'AUTHENTICATION_REQUIRED');
    const changed = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({ where: { id: actor.id }, data: { name: input.name } });
      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId || null,
          actorId: actor.id,
          action: 'ACCOUNT_PROFILE_UPDATED',
          entityType: 'USER',
          entityId: actor.id,
          metadata: { before: actor.name, after: user.name },
        },
      });
      return user;
    });
    const fullUser = await prisma.user.findUnique({
      where: { id: changed.id },
      include: { organization: true, permissions: { include: { permission: true } } },
    });
    return publicUser(fullUser);
  }

  async function changePassword(actor, input) {
    if (!actor?.id) throw new HttpError(401, 'Authentication required.', 'AUTHENTICATION_REQUIRED');
    const user = await prisma.user.findUnique({ where: { id: actor.id }, select: { id: true, passwordHash: true } });
    if (!user || !(await bcrypt.compare(input.currentPassword, user.passwordHash))) {
      throw new HttpError(400, 'Current password is incorrect.', 'CURRENT_PASSWORD_INVALID');
    }
    if (input.currentPassword === input.newPassword) {
      throw new HttpError(400, 'New password must be different from the current password.', 'PASSWORD_UNCHANGED');
    }
    const passwordHash = await bcrypt.hash(input.newPassword, 12);
    const now = clock();
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: actor.id }, data: { passwordHash } });
      await tx.authSession.updateMany({
        where: { userId: actor.id, revokedAt: null, ...(actor.sessionId ? { id: { not: actor.sessionId } } : {}) },
        data: { revokedAt: now },
      });
      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId || null,
          actorId: actor.id,
          action: 'ACCOUNT_PASSWORD_CHANGED',
          entityType: 'USER',
          entityId: actor.id,
          metadata: { otherSessionsRevoked: true },
        },
      });
    });
    return { sessionsRevoked: true };
  }

  return { login, refresh, logout, authenticateAccessToken, updateProfile, changePassword };
}

module.exports = { createAuthService };
