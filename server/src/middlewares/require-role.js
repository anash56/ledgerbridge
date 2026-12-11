const { HttpError } = require('../utils/http-error');

function requireRole(...allowedRoles) {
  return function roleGuard(req, _res, next) {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(new HttpError(403, 'You do not have permission to perform this action.', 'FORBIDDEN'));
    }
    return next();
  };
}

module.exports = { requireRole };
