const ACCESS_COOKIE_NAME = 'lb_access';
const REFRESH_COOKIE_NAME = 'lb_refresh';

function cookieOptions(config, maxAge) {
  return {
    httpOnly: true,
    secure: config.COOKIE_SECURE === 'true',
    sameSite: config.COOKIE_SAME_SITE,
    path: '/',
    ...(config.COOKIE_DOMAIN ? { domain: config.COOKIE_DOMAIN } : {}),
    ...(typeof maxAge === 'number' ? { maxAge } : {}),
  };
}

function setAuthCookies(res, config, accessToken, refreshToken, refreshMaxAgeMs) {
  res.cookie(ACCESS_COOKIE_NAME, accessToken, cookieOptions(config, 10 * 60 * 1000));
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, cookieOptions(config, refreshMaxAgeMs));
}

function clearAuthCookies(res, config) {
  res.clearCookie(ACCESS_COOKIE_NAME, cookieOptions(config));
  res.clearCookie(REFRESH_COOKIE_NAME, cookieOptions(config));
}

module.exports = {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  setAuthCookies,
  clearAuthCookies,
};
