const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { loadAuthConfig } = require('../config/auth');

function createTokenService({ config = loadAuthConfig(), clock = () => new Date() } = {}) {
  function createAccessToken(user, sessionId) {
    return jwt.sign(
      { sid: sessionId, role: user.role, organizationId: user.organizationId || null },
      config.JWT_ACCESS_SECRET,
      {
        subject: user.id,
        issuer: 'ledgerbridge-api',
        audience: 'ledgerbridge-web',
        expiresIn: config.ACCESS_TOKEN_TTL,
      },
    );
  }

  function verifyAccessToken(token) {
    return jwt.verify(token, config.JWT_ACCESS_SECRET, {
      issuer: 'ledgerbridge-api',
      audience: 'ledgerbridge-web',
    });
  }

  function createRefreshToken() {
    return crypto.randomBytes(48).toString('base64url');
  }

  function hashRefreshToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  function refreshExpiry() {
    return new Date(clock().getTime() + config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  }

  return { createAccessToken, verifyAccessToken, createRefreshToken, hashRefreshToken, refreshExpiry };
}

module.exports = { createTokenService };
