const { ACCESS_COOKIE_NAME } = require('../utils/cookies');

function createAuthenticateMiddleware({ authService }) {
  return async function authenticate(req, res, next) {
    try {
      const accessToken = req.cookies?.[ACCESS_COOKIE_NAME];
      if (!accessToken) {
        return res.status(401).json({ success: false, error: { code: 'AUTHENTICATION_REQUIRED', message: 'Authentication required.' } });
      }
      req.auth = await authService.authenticateAccessToken(accessToken);
      req.user = req.auth.user;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { createAuthenticateMiddleware };
