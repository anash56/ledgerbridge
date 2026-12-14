const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAuthConfig } = require('../src/config/auth');

const BASE = {
  JWT_ACCESS_SECRET: 'test-only-access-secret-key-at-least-32-chars',
  FRONTEND_ORIGIN: 'https://app.example.com',
};

test('loadAuthConfig keeps dev defaults when NODE_ENV is development', () => {
  const cfg = loadAuthConfig({ ...BASE, NODE_ENV: 'development' });
  assert.equal(cfg.COOKIE_SECURE, 'false');
  assert.equal(cfg.COOKIE_SAME_SITE, 'lax');
});

test('loadAuthConfig refuses to start in production unless COOKIE_SECURE=true', () => {
  assert.throws(
    () => loadAuthConfig({ ...BASE, NODE_ENV: 'production', COOKIE_SECURE: 'false', COOKIE_SAME_SITE: 'none' }),
    /COOKIE_SECURE must be "true"/,
  );
  assert.throws(
    () => loadAuthConfig({ ...BASE, NODE_ENV: 'production' }),
    /COOKIE_SECURE must be "true"/,
  );
});

test('loadAuthConfig warns in production when COOKIE_SAME_SITE is not none and passes cleanly when none + secure', () => {
  const warnings = [];
  const logger = { warn: (msg) => warnings.push(msg) };

  const laxCfg = loadAuthConfig({ ...BASE, NODE_ENV: 'production', COOKIE_SECURE: 'true', COOKIE_SAME_SITE: 'lax' }, { logger });
  assert.equal(laxCfg.COOKIE_SECURE, 'true');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /COOKIE_SAME_SITE=none/);

  const noneCfg = loadAuthConfig({ ...BASE, NODE_ENV: 'production', COOKIE_SECURE: 'true', COOKIE_SAME_SITE: 'none' }, { logger });
  assert.equal(noneCfg.COOKIE_SAME_SITE, 'none');
  assert.equal(warnings.length, 1);
});

