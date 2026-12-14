const { loginSchema } = require('../validators/auth.validators');
const { updateProfileSchema, changePasswordSchema } = require('../validators/account.validators');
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
    const startedAt = Date.now();
    try {
      const credentials = loginSchema.parse(req.body);
      const session = await authService.login(credentials, metadata(req));
      console.info(`[auth] login succeeded in ${Date.now() - startedAt}ms`);
      return sendSession(res, session);
    } catch (error) {
      console.error(`[auth] login failed in ${Date.now() - startedAt}ms:`, error.code || error.message);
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

  async function updateProfile(req, res, next) {
    try {
      const input = updateProfileSchema.parse(req.body);
      const user = await authService.updateProfile(req.user, input);
      return res.status(200).json({ success: true, data: { user } });
    } catch (error) { return next(error); }
  }

  async function changePassword(req, res, next) {
    try {
      const input = changePasswordSchema.parse(req.body);
      const result = await authService.changePassword({ ...req.user, sessionId: req.auth.sessionId }, input);
      return res.status(200).json({ success: true, data: result, message: 'Password updated. Other active sessions were revoked.' });
    } catch (error) { return next(error); }
  }

  function me(req, res) {
    return res.status(200).json({ success: true, data: { user: req.auth.user } });
  }

  return { login, refresh, logout, me, updateProfile, changePassword };
}

module.exports = { createAuthController };
