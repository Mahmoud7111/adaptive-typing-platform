/**
 * Unit tests for Google OAuth 2.0 / OIDC PKCE + JWKS verification,
 * verified-email account linking, HTTP callback routes, and passwordless
 * OAuth-only account deletion/guards.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createGoogleOAuthClient } from '../../src/integrations/oauth/google.js';
import { createAuthService } from '../../src/modules/auth/service.js';
import { createUserService } from '../../src/modules/users/service.js';
import { publicUserSchema } from '@typeflow/shared';

const JWT_SECRET = 'test-only-secret-with-at-least-32-characters';
const CLIENT_URL = 'http://localhost:5173';
const GOOGLE_CLIENT_ID = 'typeflow-google-client-id.apps.googleusercontent.com';
const GOOGLE_CLIENT_SECRET = 'typeflow-google-client-secret';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = {
  ...publicKey.export({ format: 'jwk' }),
  kid: 'google-test-kid-1',
  alg: 'RS256',
  use: 'sig',
};

function signGoogleIdToken(claims) {
  return jwt.sign(claims, privateKey, {
    algorithm: 'RS256',
    keyid: publicJwk.kid,
    issuer: 'https://accounts.google.com',
    audience: GOOGLE_CLIENT_ID,
    expiresIn: 300,
  });
}

function createInMemoryAuthDb(initialUsers = []) {
  const users = new Map(initialUsers.map((u) => [u.id, { ...u }]));
  const sessions = [];
  let counter = 1;

  const txClient = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    user: {
      async findUnique({ where }) {
        for (const u of users.values()) {
          if (where.id && u.id === where.id) return { ...u };
          if (where.googleId && u.googleId === where.googleId) return { ...u };
          if (where.email && u.email === where.email) return { ...u };
        }
        return null;
      },
      async count({ where }) {
        let total = 0;
        for (const u of users.values()) {
          if (where.role && u.role !== where.role) continue;
          if (where.isActive !== undefined && u.isActive !== where.isActive) continue;
          if (where.id?.not && u.id === where.id.not) continue;
          total += 1;
        }
        return total;
      },
      async create({ data }) {
        const id = `00000000-0000-4000-8000-${String(counter++).padStart(12, '0')}`;
        const row = {
          id,
          isActive: true,
          username: null,
          experienceLevel: 'beginner',
          timezone: 'UTC',
          targetWpm: 40,
          dailyGoalMinutes: 10,
          largeText: false,
          reducedPressure: false,
          themePreference: 'system',
          uiLocale: 'en',
          xp: 0,
          level: 1,
          streak: 0,
          ...data,
        };
        users.set(id, row);
        return { ...row };
      },
      async update({ where, data }) {
        const current = users.get(where.id);
        const updated = { ...current, ...data };
        users.set(where.id, updated);
        return { ...updated };
      },
      async delete({ where }) {
        const current = users.get(where.id);
        users.delete(where.id);
        return current;
      },
    },
    authSession: {
      async create({ data }) {
        const row = {
          id: `10000000-0000-4000-8000-${String(counter++).padStart(12, '0')}`,
          revokedAt: null,
          ...data,
        };
        sessions.push(row);
        return row;
      },
      async updateMany() {
        return { count: 0 };
      },
    },
    typingSession: { findMany: async () => [] },
    adminAuditLog: { updateMany: async () => ({ count: 0 }) },
  };

  return {
    users,
    sessions,
    database: {
      ...txClient,
      async $transaction(work) {
        return work(txClient);
      },
    },
  };
}

test('Google OAuth client validates PKCE, state, nonce, and RS256 JWKS ID token', async () => {
  const oauth = createGoogleOAuthClient({
    config: {
      JWT_SECRET,
      GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET,
      GOOGLE_CALLBACK_URL: 'http://localhost:5000/api/v1/auth/google/callback',
    },
    fetchImpl: async (url, options) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        const params = new URLSearchParams(options.body);
        assert.equal(params.get('grant_type'), 'authorization_code');
        assert.equal(params.get('code'), 'auth-code-123');
        assert.ok(params.get('code_verifier'));
        const decodedState = jwt.verify(beginResult.stateToken, JWT_SECRET, {
          audience: 'typeflow-oauth-state',
        });
        const idToken = signGoogleIdToken({
          sub: 'google-sub-42',
          email: 'Grace@Example.com',
          email_verified: true,
          name: 'Grace Hopper',
          nonce: decodedState.nonce,
        });
        return new Response(JSON.stringify({ id_token: idToken }), { status: 200 });
      }
      if (String(url).includes('googleapis.com/oauth2/v3/certs')) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { 'cache-control': 'public, max-age=3600' },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    },
  });

  const beginResult = oauth.begin();
  const authUrl = new URL(beginResult.authorizationUrl);
  assert.equal(authUrl.origin, 'https://accounts.google.com');
  assert.equal(authUrl.searchParams.get('client_id'), GOOGLE_CLIENT_ID);
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');

  const verified = await oauth.verifyCallback({
    code: 'auth-code-123',
    state: authUrl.searchParams.get('state'),
    stateToken: beginResult.stateToken,
  });
  assert.deepEqual(verified, {
    googleId: 'google-sub-42',
    email: 'grace@example.com',
    name: 'Grace Hopper',
    emailVerified: true,
  });

  await assert.rejects(
    oauth.verifyCallback({
      code: 'auth-code-123',
      state: 'tampered-state',
      stateToken: beginResult.stateToken,
    }),
    { status: 400, code: 'OAUTH_INVALID_STATE' },
  );
});

test('Google OAuth client fails closed when unconfigured or email is unverified', async () => {
  const unconfigured = createGoogleOAuthClient({ config: { JWT_SECRET } });
  assert.equal(unconfigured.isConfigured, false);
  assert.throws(() => unconfigured.begin(), { status: 503, code: 'OAUTH_NOT_CONFIGURED' });

  let savedStateToken = '';
  const oauth = createGoogleOAuthClient({
    config: { JWT_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET },
    fetchImpl: async (url) => {
      if (String(url).includes('token')) {
        const decodedState = jwt.verify(savedStateToken, JWT_SECRET, {
          audience: 'typeflow-oauth-state',
        });
        const idToken = signGoogleIdToken({
          sub: 'google-sub-99',
          email: 'unverified@example.com',
          email_verified: false,
          nonce: decodedState.nonce,
        });
        return new Response(JSON.stringify({ id_token: idToken }), { status: 200 });
      }
      return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
    },
  });
  const started = oauth.begin();
  savedStateToken = started.stateToken;
  const state = new URL(started.authorizationUrl).searchParams.get('state');

  await assert.rejects(
    oauth.verifyCallback({ code: 'abc', state, stateToken: started.stateToken }),
    { status: 403, code: 'OAUTH_EMAIL_UNVERIFIED' },
  );
});

test('authService.loginWithGoogle creates new user, links verified local user, and blocks unverified linking', async () => {
  const verifiedLocalId = '22222222-2222-4222-8222-222222222222';
  const unverifiedLocalId = '33333333-3333-4333-8333-333333333333';
  const { database, users, sessions } = createInMemoryAuthDb([
    {
      id: verifiedLocalId,
      email: 'verified@example.com',
      passwordHash: '$2b$10$existinghash',
      googleId: null,
      authProvider: 'local',
      role: 'STUDENT',
      isActive: true,
      emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
      name: 'Verified Local',
      username: null,
      experienceLevel: 'beginner',
      timezone: 'UTC',
      targetWpm: 40,
      dailyGoalMinutes: 10,
      largeText: false,
      reducedPressure: false,
      themePreference: 'system',
      uiLocale: 'en',
      xp: 0,
      level: 1,
      streak: 0,
    },
    {
      id: unverifiedLocalId,
      email: 'unverified@example.com',
      passwordHash: '$2b$10$existinghash',
      googleId: null,
      authProvider: 'local',
      role: 'STUDENT',
      isActive: true,
      emailVerifiedAt: null,
      name: 'Unverified Local',
      username: null,
      experienceLevel: 'beginner',
      timezone: 'UTC',
      targetWpm: 40,
      dailyGoalMinutes: 10,
      largeText: false,
      reducedPressure: false,
      themePreference: 'system',
      uiLocale: 'en',
      xp: 0,
      level: 1,
      streak: 0,
    },
  ]);

  const service = createAuthService({
    database,
    config: { CLIENT_URL, JWT_SECRET },
    sendMail: async () => {},
  });

  // 1. New passwordless Google student account
  const fresh = await service.loginWithGoogle({
    googleId: 'g-new-1',
    email: 'newgoogle@example.com',
    name: 'New Google User',
    emailVerified: true,
  });
  assert.equal(fresh.user.authProvider, 'google');
  assert.equal(fresh.user.hasPassword, false);
  assert.match(fresh.csrfToken, /^[a-f0-9]{64}$/);
  publicUserSchema.parse(fresh.user);
  assert.equal(sessions.length, 1);

  // Password login against passwordless OAuth account fails cleanly with 401
  await assert.rejects(
    service.login({ email: 'newgoogle@example.com', password: 'AnyPassword123' }),
    { status: 401, code: 'INVALID_CREDENTIALS' },
  );

  // 2. Safe linking to verified local account preserves passwordHash
  const linked = await service.loginWithGoogle({
    googleId: 'g-link-2',
    email: 'verified@example.com',
    name: 'Ignored Name',
    emailVerified: true,
  });
  assert.equal(linked.user.id, verifiedLocalId);
  assert.equal(linked.user.hasPassword, true);
  assert.equal(users.get(verifiedLocalId).googleId, 'g-link-2');
  assert.equal(users.get(verifiedLocalId).passwordHash, '$2b$10$existinghash');

  // 3. Refuses linking to unverified local account
  await assert.rejects(
    service.loginWithGoogle({
      googleId: 'g-conflict-3',
      email: 'unverified@example.com',
      name: 'Conflict',
      emailVerified: true,
    }),
    { status: 409, code: 'EMAIL_UNVERIFIED_CONFLICT' },
  );
});

test('GET /api/v1/auth/google and callback set HttpOnly cookies and redirect safely', async () => {
  const { database } = createInMemoryAuthDb();
  const fakeGoogleOAuth = {
    isConfigured: true,
    begin() {
      return {
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=s123',
        stateToken: 'signed-state-token',
        maxAgeMs: 600_000,
      };
    },
    async verifyCallback({ code, state, stateToken }) {
      assert.equal(code, 'ok-code');
      assert.equal(state, 's123');
      assert.equal(stateToken, 'signed-state-token');
      return {
        googleId: 'g-route-1',
        email: 'route@example.com',
        name: 'Route User',
        emailVerified: true,
      };
    },
  };

  const app = createApp({
    clientUrl: CLIENT_URL,
    config: { NODE_ENV: 'test', CLIENT_URL, JWT_SECRET },
    database,
    googleOAuth: fakeGoogleOAuth,
    sendMail: async () => {},
  });

  const startRes = await request(app).get('/api/v1/auth/google').expect(302);
  assert.equal(startRes.headers.location, 'https://accounts.google.com/o/oauth2/v2/auth?state=s123');
  const stateCookie = startRes.headers['set-cookie'].find((c) => c.startsWith('oauth_state='));
  assert.ok(stateCookie && stateCookie.includes('HttpOnly'));

  const cbRes = await request(app)
    .get('/api/v1/auth/google/callback?code=ok-code&state=s123')
    .set('Cookie', stateCookie.split(';')[0])
    .expect(302);
  assert.equal(cbRes.headers.location, `${CLIENT_URL}/dashboard`);
  assert.ok(cbRes.headers['set-cookie'].some((c) => c.startsWith('token=') && c.includes('HttpOnly')));

  const deniedRes = await request(app)
    .get('/api/v1/auth/google/callback?error=access_denied')
    .expect(302);
  assert.equal(deniedRes.headers.location, `${CLIENT_URL}/login?oauthError=access_denied`);
});

test('Google OAuth callback redirects admin accounts to the admin shell', async () => {
  const adminUser = {
    id: '55555555-5555-4555-8555-555555555555',
    email: 'admin-google@example.com',
    passwordHash: null,
    googleId: 'g-admin-route',
    authProvider: 'google',
    role: 'ADMIN',
    isActive: true,
    emailVerifiedAt: new Date(),
    placementDone: true,
  };
  const { database } = createInMemoryAuthDb([adminUser]);
  const fakeGoogleOAuth = {
    isConfigured: true,
    begin() {
      return {
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=admin-state',
        stateToken: 'signed-admin-state-token',
        maxAgeMs: 600_000,
      };
    },
    async verifyCallback({ code, state, stateToken }) {
      assert.equal(code, 'admin-code');
      assert.equal(state, 'admin-state');
      assert.equal(stateToken, 'signed-admin-state-token');
      return {
        googleId: 'g-admin-route',
        email: 'admin-google@example.com',
        name: 'Google Admin',
        emailVerified: true,
      };
    },
  };

  const app = createApp({
    clientUrl: CLIENT_URL,
    config: { NODE_ENV: 'test', CLIENT_URL, JWT_SECRET },
    database,
    googleOAuth: fakeGoogleOAuth,
    sendMail: async () => {},
  });

  const startRes = await request(app).get('/api/v1/auth/google').expect(302);
  const stateCookie = startRes.headers['set-cookie'].find((cookie) =>
    cookie.startsWith('oauth_state='),
  );
  assert.ok(stateCookie);

  const callbackRes = await request(app)
    .get('/api/v1/auth/google/callback?code=admin-code&state=admin-state')
    .set('Cookie', stateCookie.split(';')[0])
    .expect(302);
  assert.equal(callbackRes.headers.location, `${CLIENT_URL}/admin`);
  assert.ok(
    callbackRes.headers['set-cookie'].some(
      (cookie) => cookie.startsWith('token=') && cookie.includes('HttpOnly'),
    ),
  );
});

test('passwordless OAuth accounts support safe deletion and guard password-only operations', async () => {
  const oauthUserId = '44444444-4444-4444-8444-444444444444';
  const oauthUser = {
    id: oauthUserId,
    email: 'oauth-only@example.com',
    passwordHash: null,
    googleId: 'g-del-1',
    authProvider: 'google',
    role: 'STUDENT',
    isActive: true,
  };
  const { database, users } = createInMemoryAuthDb([oauthUser]);
  const userService = createUserService({
    database,
    config: { CLIENT_URL, JWT_SECRET },
    sendMail: async () => {},
  });

  await assert.rejects(
    userService.changePassword(oauthUser, {
      currentPassword: 'Password123',
      newPassword: 'NewPassword123',
      confirmPassword: 'NewPassword123',
    }),
    { status: 400, code: 'PASSWORD_NOT_SET' },
  );

  await assert.rejects(
    userService.remove(oauthUser, { confirmEmail: 'wrong@example.com' }),
    { status: 400, code: 'INVALID_CONFIRMATION' },
  );

  const deleted = await userService.remove(oauthUser, { confirmEmail: 'oauth-only@example.com' });
  assert.equal(deleted.message, 'Account and personal data deleted');
  assert.equal(users.has(oauthUserId), false);
});
