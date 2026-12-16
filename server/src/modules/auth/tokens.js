import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const generateToken = () => randomBytes(32).toString('hex');
export const hashToken = token => createHash('sha256').update(token).digest('hex');
export const csrfToken = (sessionId, secret) => createHmac('sha256', secret).update(`csrf:${sessionId}`).digest('hex');
export function matchesToken(received, expected) {
  if (typeof received !== 'string' || !/^[a-f0-9]{64}$/.test(received)) return false;
  return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}
/**
 * Build HttpOnly session cookie options from validated deployment configuration.
 * Review COOKIE_SAME_SITE and COOKIE_SECURE for cross-origin production deployments.
 */
export function cookieOptions(config = {}) {
  const sameSite = config.COOKIE_SAME_SITE ?? 'lax';
  const secure =
    config.COOKIE_SECURE === 'true'
      ? true
      : config.COOKIE_SECURE === 'false'
        ? false
        : config.NODE_ENV === 'production' || sameSite === 'none';

  return {
    httpOnly: true,
    sameSite,
    secure,
    path: '/',
  };
}
