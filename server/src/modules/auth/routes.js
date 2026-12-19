import { Router } from 'express';
import { authLimiter } from '../../middleware/rateLimit.js';
import { registerSchema, loginSchema, emailSchema, verifyEmailSchema, resetPasswordSchema } from '@typeflow/shared';
import { HttpError, parse } from '../../middleware/validate.js';
import { csrf, createAuthMiddleware } from '../../middleware/auth.js';
import { createGoogleOAuthClient } from '../../integrations/oauth/google.js';
import { createAuthService } from './service.js';
import { cookieOptions, csrfToken } from './tokens.js';
import { publicUser } from '../users/dto.js';

const OAUTH_STATE_COOKIE = 'oauth_state';

/**
 * Choose the landing route after Google sign-in. Admins must land in their
 * authorized shell because the client keeps `/dashboard` student-only.
 */
export function postOAuthDestination(user) {
  if (user?.role === 'admin') {
    return '/admin';
  }
  if (user?.role === 'student' && user?.placementDone === false) {
    return '/placement';
  }
  return '/dashboard';
}

export function authRoutes(deps) {
  const router = Router();
  const service = createAuthService(deps);
  const authenticate = createAuthMiddleware(deps);
  const googleOAuth = deps.googleOAuth ?? createGoogleOAuthClient({
    config: deps.config,
    now: deps.now,
  });
  const limit = authLimiter();

  function clientRedirect(path, params = {}) {
    const url = new URL(path, deps.config.CLIENT_URL);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  router.post(['/register', '/signup'], limit, async (req, res) => res.status(201).json(await service.register(parse(registerSchema, req.body))));
  router.post('/verify-email', limit, async (req, res) => res.json(await service.verify(parse(verifyEmailSchema, req.body))));
  router.post('/resend-verification', limit, async (req, res) => res.json(await service.resend(parse(emailSchema, req.body))));
  router.post('/login', limit, async (req, res) => {
    const { token, ...body } = await service.login(parse(loginSchema, req.body));
    res.cookie('token', token, { ...cookieOptions(deps.config), maxAge: 7 * 86400000 }).json(body);
  });
  router.get('/google', limit, (req, res) => {
    const { authorizationUrl, stateToken, maxAgeMs } = googleOAuth.begin();
    res.cookie(OAUTH_STATE_COOKIE, stateToken, {
      ...cookieOptions(deps.config),
      maxAge: maxAgeMs,
    });
    res.redirect(302, authorizationUrl);
  });
  router.get('/google/callback', limit, async (req, res) => {
    const stateToken = req.cookies?.[OAUTH_STATE_COOKIE];
    res.clearCookie(OAUTH_STATE_COOKIE, cookieOptions(deps.config));

    if (typeof req.query.error === 'string' && req.query.error) {
      return res.redirect(302, clientRedirect('/login', { oauthError: 'access_denied' }));
    }

    try {
      const identity = await googleOAuth.verifyCallback({
        code: typeof req.query.code === 'string' ? req.query.code : '',
        state: typeof req.query.state === 'string' ? req.query.state : '',
        stateToken,
      });
      const { token, user } = await service.loginWithGoogle(identity);
      res.cookie('token', token, { ...cookieOptions(deps.config), maxAge: 7 * 86400000 });
      return res.redirect(302, clientRedirect(postOAuthDestination(user)));
    } catch (error) {
      if (error instanceof HttpError) {
        return res.redirect(302, clientRedirect('/login', { oauthError: error.code }));
      }
      throw error;
    }
  });
  router.get('/me', authenticate, (req, res) => res.json({ user: publicUser(req.user), csrfToken: csrfToken(req.authSessionId, deps.config.JWT_SECRET) }));
  router.post('/logout', authenticate, csrf(deps.config), async (req, res) => {
    const result = await service.logout(req.authSessionId);
    res.clearCookie('token', cookieOptions(deps.config)).json(result);
  });
  router.post('/forgot-password', limit, async (req, res) => res.json(await service.forgot(parse(emailSchema, req.body))));
  router.post('/reset-password', limit, async (req, res) => res.json(await service.reset(parse(resetPasswordSchema, req.body))));
  return router;
}
