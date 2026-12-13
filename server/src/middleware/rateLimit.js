/**
 * Bounded request rate limiters for authentication and sensitive account/settings actions.
 */
import { rateLimit } from 'express-rate-limit';

const RATE_LIMITED_BODY = {
  error: {
    code: 'RATE_LIMITED',
    message: 'Too many attempts. Please try again later.',
  },
};

/**
 * Rate limiter protecting authentication and password/account mutation routes.
 *
 * @param {object} [overrides={}] Optional windowMs, limit, or express-rate-limit overrides.
 */
export function authLimiter(overrides = {}) {
  return rateLimit({
    windowMs: 15 * 60000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: RATE_LIMITED_BODY,
    ...overrides,
  });
}

/**
 * Stricter rate limiter for sensitive admin provisioning or settings activation routes.
 *
 * @param {object} [overrides={}] Optional windowMs, limit, or express-rate-limit overrides.
 */
export function sensitiveActionLimiter(overrides = {}) {
  return rateLimit({
    windowMs: 15 * 60000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: RATE_LIMITED_BODY,
    ...overrides,
  });
}

/**
 * Abuse rate limiter for state-changing forum submissions (threads, replies, reports).
 *
 * @param {object} [overrides={}] Optional windowMs, limit, or express-rate-limit overrides.
 */
export function forumWriteLimiter(overrides = {}) {
  return rateLimit({
    windowMs: 15 * 60000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: RATE_LIMITED_BODY,
    ...overrides,
  });
}
