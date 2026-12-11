const { loginSchema } = require('../validators/auth.validators');
const { REFRESH_COOKIE_NAME, setAuthCookies, clearAuthCookies } = require('../utils/cookies');

function createAuthController({ authService, authConfig }) {
  function metadata(req) {
    return { userAgent: req.get('user-agent'), ipAddress: req.ip };
  }

  function sendSession(res, session) {
    setAuthCookies(res, authConfig, session.accessToken, session.refreshToken, session.refreshMaxAgeMs);
    return res.status(200).json({ success: true, data: { user: session.user } });
  }

  async function login(req, res, next) {
    try {
      const credentials = loginSchema.parse(req.body);
      const session = await authService.login(credentials, metadata(req));
      return sendSession(res, session);
    } catch (error) {
      return next(error);
    }
  }

  async function refresh(req, res, next) {
    try {
      const session = await authService.refresh(req.cookies?.[REFRESH_COOKIE_NAME], metadata(req));
      return sendSession(res, session);
    } catch (error) {
      clearAuthCookies(res, authConfig);
      return next(error);
    }
  }

  async function logout(req, res, next) {
    try {
      await authService.logout({ sessionId: req.auth?.sessionId, refreshToken: req.cookies?.[REFRESH_COOKIE_NAME] });
      clearAuthCookies(res, authConfig);
      return res.status(200).json({ success: true, message: 'Logged out successfully.' });
    } catch (error) {
      return next(error);
    }
  }

  function me(req, res) {
    return res.status(200).json({ success: true, data: { user: req.auth.user } });
  }

  return { login, refresh, logout, me };
}

module.exports = { createAuthController };
