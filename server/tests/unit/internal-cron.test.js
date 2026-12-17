/**
 * Unit tests for the CRON_SECRET-protected internal maintenance endpoint and
 * related environment configuration.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { parseEnvironment, redactEnvironment } from '../../src/config/env.js';

const clientUrl = 'http://localhost:5173';
const cronSecret = 'cron-secret-at-least-16-chars';

function buildApp(config = {}) {
  return createApp({
    clientUrl,
    database: {},
    config: { NODE_ENV: 'test', CLIENT_URL: clientUrl, ...config },
  });
}

test('internal cron endpoint fails closed without CRON_SECRET or valid bearer token', async () => {
  const unconfigured = buildApp();
  const missingConfig = await request(unconfigured).get('/api/v1/internal/cron').expect(503);
  assert.equal(missingConfig.body.error.code, 'CRON_NOT_CONFIGURED');

  const app = buildApp({ CRON_SECRET: cronSecret });
  const missingHeader = await request(app).get('/api/v1/internal/cron').expect(401);
  assert.equal(missingHeader.body.error.code, 'UNAUTHORIZED');

  await request(app)
    .get('/api/v1/internal/cron')
    .set('Authorization', 'Bearer wrong-secret-value')
    .expect(401);
});

test('environment accepts optional CRON_SECRET and redacts it from diagnostics', () => {
  const base = {
    DATABASE_URL: 'postgresql://localhost/typeflow_dev',
    CLIENT_URL: clientUrl,
    JWT_SECRET: 'test-only-secret-with-at-least-32-characters',
  };

  const defaultConfig = parseEnvironment(base);
  assert.equal(defaultConfig.CRON_SECRET, '');
  assert.equal(defaultConfig.ARTIFACT_DIR, '');

  const configured = parseEnvironment({ ...base, CRON_SECRET: cronSecret, ARTIFACT_DIR: '/tmp/artifacts' });
  assert.equal(configured.CRON_SECRET, cronSecret);
  assert.equal(configured.ARTIFACT_DIR, '/tmp/artifacts');

  const redacted = redactEnvironment(configured);
  assert.equal('CRON_SECRET' in redacted, false);
  assert.equal(JSON.stringify(redacted).includes(cronSecret), false);
  assert.equal(redacted.CRON_CONFIGURED, true);

  assert.throws(() => parseEnvironment({ ...base, CRON_SECRET: 'short' }), {
    message: 'Invalid environment: CRON_SECRET',
  });
});
