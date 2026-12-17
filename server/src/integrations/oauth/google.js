/**
 * Official Google OAuth 2.0 + OpenID Connect (OIDC) integration using PKCE,
 * signed HttpOnly state cookies, and Google JWKS cryptographic ID-token verification.
 * All external network calls execute outside database transactions.
 */
import { createHash, createPublicKey, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { HttpError } from '../../middleware/validate.js';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const STATE_AUDIENCE = 'typeflow-oauth-state';
const STATE_TTL_SECONDS = 600;
const DEFAULT_JWKS_TTL_MS = 3600_000;

/**
 * Encodes a Buffer as RFC 7636 base64url without padding.
 *
 * @param {Buffer} buffer Raw bytes.
 * @returns {string} Base64url string.
 */
function toBase64Url(buffer) {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Constant-time string comparison for OAuth state and nonce verification.
 *
 * @param {string} received Untrusted value from callback.
 * @param {string} expected Expected value from signed state cookie.
 * @returns {boolean} True when both are non-empty equal strings.
 */
function safeEqual(received, expected) {
  if (typeof received !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  if (left.length === 0 || left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

/**
 * Parses `max-age` from a Cache-Control header to cache Google JWKS safely.
 *
 * @param {string|null} header Cache-Control header value.
 * @returns {number} Cache lifetime in milliseconds.
 */
function parseMaxAgeMs(header) {
  if (typeof header !== 'string') {
    return DEFAULT_JWKS_TTL_MS;
  }
  const match = header.match(/max-age=(\d+)/i);
  if (!match) {
    return DEFAULT_JWKS_TTL_MS;
  }
  return Math.max(60, Number(match[1])) * 1000;
}

/**
 * Builds a Google OAuth 2.0 / OIDC client bound to validated environment config.
 *
 * @param {object} options Client dependencies.
 * @param {object} options.config Validated server environment configuration.
 * @param {Function} [options.fetchImpl=fetch] Injectable Fetch implementation for tests.
 * @param {Function} [options.now] Injectable clock returning a Date.
 * @returns {object} OAuth helper with `isConfigured`, `begin`, and `verifyCallback`.
 */
export function createGoogleOAuthClient({
  config = {},
  fetchImpl = fetch,
  now = () => new Date(),
} = {}) {
  let cachedJwks = null;
  let jwksExpiresAt = 0;

  const clientId = config.GOOGLE_CLIENT_ID ?? '';
  const clientSecret = config.GOOGLE_CLIENT_SECRET ?? '';
  const isConfigured = Boolean(clientId && clientSecret);

  function resolveCallbackUrl() {
    if (config.GOOGLE_CALLBACK_URL) {
      return config.GOOGLE_CALLBACK_URL;
    }
    const port = config.PORT ?? 5000;
    return `http://localhost:${port}/api/v1/auth/google/callback`;
  }

  async function fetchJwks(forceRefresh = false) {
    const currentMs = now().getTime();
    if (!forceRefresh && cachedJwks && currentMs < jwksExpiresAt) {
      return cachedJwks;
    }
    const response = await fetchImpl(GOOGLE_JWKS_ENDPOINT, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new HttpError(503, 'OAUTH_UNAVAILABLE', 'Unable to verify Google credentials right now');
    }
    const payload = await response.json();
    if (!Array.isArray(payload?.keys)) {
      throw new HttpError(503, 'OAUTH_UNAVAILABLE', 'Invalid Google key set response');
    }
    cachedJwks = payload.keys;
    jwksExpiresAt = currentMs + parseMaxAgeMs(response.headers?.get?.('cache-control'));
    return cachedJwks;
  }

  async function verifyIdToken(idToken, expectedNonce) {
    const decoded = jwt.decode(idToken, { complete: true });
    const kid = decoded?.header?.kid;
    const alg = decoded?.header?.alg;
    if (!kid || alg !== 'RS256') {
      throw new HttpError(401, 'OAUTH_INVALID_TOKEN', 'Invalid Google identity token');
    }

    let keys = await fetchJwks(false);
    let jwk = keys.find((entry) => entry.kid === kid && entry.kty === 'RSA');
    if (!jwk) {
      // Refresh once to handle routine Google signing key rotation.
      keys = await fetchJwks(true);
      jwk = keys.find((entry) => entry.kid === kid && entry.kty === 'RSA');
    }
    if (!jwk) {
      throw new HttpError(401, 'OAUTH_INVALID_TOKEN', 'Unknown Google signing key');
    }

    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    let claims;
    try {
      claims = jwt.verify(idToken, publicKey, {
        algorithms: ['RS256'],
        audience: clientId,
        issuer: GOOGLE_ISSUERS,
        clockTimestamp: Math.floor(now().getTime() / 1000),
      });
    } catch {
      throw new HttpError(401, 'OAUTH_INVALID_TOKEN', 'Google identity token verification failed');
    }

    if (!safeEqual(claims.nonce, expectedNonce)) {
      throw new HttpError(401, 'OAUTH_INVALID_STATE', 'Google login nonce mismatch');
    }
    if (typeof claims.sub !== 'string' || !claims.sub.trim()) {
      throw new HttpError(401, 'OAUTH_INVALID_TOKEN', 'Google account subject missing');
    }
    if (typeof claims.email !== 'string' || !claims.email.trim()) {
      throw new HttpError(401, 'OAUTH_INVALID_TOKEN', 'Google account email missing');
    }
    // Never accept or link accounts using an unverified email claim.
    if (claims.email_verified !== true) {
      throw new HttpError(403, 'OAUTH_EMAIL_UNVERIFIED', 'Google account email must be verified');
    }

    const trimmedName = typeof claims.name === 'string' && claims.name.trim()
      ? claims.name.trim().slice(0, 100)
      : null;

    return {
      googleId: claims.sub,
      email: claims.email.trim().toLowerCase(),
      name: trimmedName,
      emailVerified: true,
    };
  }

  return {
    isConfigured,

    /**
     * Generates a Google authorization URL with PKCE + CSRF state + OIDC nonce
     * and signs the companion HttpOnly state cookie payload.
     */
    begin() {
      if (!isConfigured) {
        throw new HttpError(503, 'OAUTH_NOT_CONFIGURED', 'Google sign-in is not configured');
      }
      const state = randomBytes(32).toString('hex');
      const nonce = randomBytes(32).toString('hex');
      const codeVerifier = toBase64Url(randomBytes(32));
      const codeChallenge = toBase64Url(createHash('sha256').update(codeVerifier).digest());

      const stateToken = jwt.sign(
        { state, nonce, codeVerifier },
        config.JWT_SECRET,
        {
          algorithm: 'HS256',
          issuer: 'typeflow',
          audience: STATE_AUDIENCE,
          expiresIn: STATE_TTL_SECONDS,
        },
      );

      const url = new URL(GOOGLE_AUTH_ENDPOINT);
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', resolveCallbackUrl());
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'openid email profile');
      url.searchParams.set('state', state);
      url.searchParams.set('nonce', nonce);
      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('prompt', 'select_account');

      return {
        authorizationUrl: url.toString(),
        stateToken,
        maxAgeMs: STATE_TTL_SECONDS * 1000,
      };
    },

    /**
     * Validates the signed state cookie, exchanges the authorization code with PKCE,
     * and verifies the returned Google OIDC ID token.
     */
    async verifyCallback({ code, state, stateToken }) {
      if (!isConfigured) {
        throw new HttpError(503, 'OAUTH_NOT_CONFIGURED', 'Google sign-in is not configured');
      }
      if (typeof code !== 'string' || !code.trim() || typeof state !== 'string' || !stateToken) {
        throw new HttpError(400, 'OAUTH_INVALID_STATE', 'Invalid or expired Google sign-in state');
      }

      let stored;
      try {
        stored = jwt.verify(stateToken, config.JWT_SECRET, {
          algorithms: ['HS256'],
          issuer: 'typeflow',
          audience: STATE_AUDIENCE,
          clockTimestamp: Math.floor(now().getTime() / 1000),
        });
      } catch {
        throw new HttpError(400, 'OAUTH_INVALID_STATE', 'Invalid or expired Google sign-in state');
      }

      if (!safeEqual(state, stored.state)) {
        throw new HttpError(400, 'OAUTH_INVALID_STATE', 'Google sign-in state mismatch');
      }

      const body = new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: resolveCallbackUrl(),
        grant_type: 'authorization_code',
        code_verifier: stored.codeVerifier,
      });

      const tokenResponse = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
      });

      if (!tokenResponse.ok) {
        throw new HttpError(401, 'OAUTH_EXCHANGE_FAILED', 'Unable to complete Google sign-in');
      }

      const tokens = await tokenResponse.json();
      if (typeof tokens?.id_token !== 'string' || !tokens.id_token) {
        throw new HttpError(401, 'OAUTH_INVALID_TOKEN', 'Google response did not include an ID token');
      }

      return verifyIdToken(tokens.id_token, stored.nonce);
    },
  };
}
