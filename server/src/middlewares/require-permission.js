const { HttpError } = require('../utils/http-error');

function requirePermission(...allowedCodes) {
  if (!allowedCodes.length || allowedCodes.some((code) => typeof code !== 'string' || !code.trim())) {
    throw new TypeError('requirePermission needs at least one permission code.');
  }

  return function permissionGuard(req, _res, next) {
    if (!req.user) {
      return next(new HttpError(401, 'Authentication required.', 'AUTHENTICATION_REQUIRED'));
    }
    if (req.user.role === 'PLATFORM_ADMIN') return next();

    const granted = new Set(req.user.permissions || []);
    if (!allowedCodes.some((code) => granted.has(code))) {
      return next(new HttpError(403, 'You do not have permission to perform this action.', 'PERMISSION_REQUIRED'));
    }
    return next();
  };
}

module.exports = { requirePermission };
