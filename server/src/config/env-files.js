/**
 * Loads server environment files for the active runtime mode.
 *
 * Precedence (highest first):
 *   1. Real process environment (shell or hosting provider, e.g. Vercel)
 *   2. `.env.<mode>` (optional, gitignored, e.g. `.env.production` for Neon)
 *   3. `.env` (base/local development defaults)
 *
 * Mode files are loaded first because dotenv does not override existing
 * process env values; the base `.env` then fills in anything still missing.
 */
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

/**
 * Load optional mode-specific and base environment files from `server/`.
 *
 * @param {string} [mode=process.env.NODE_ENV || 'development'] Runtime mode.
 * @returns {void}
 */
export function loadEnvironmentFiles(mode = process.env.NODE_ENV || 'development') {
  // Only allow simple mode names so the filename cannot escape the server directory.
  const safeMode = typeof mode === 'string' && /^[a-z]+$/i.test(mode) ? mode : 'development';

  dotenv.config({
    path: fileURLToPath(new URL(`../../.env.${safeMode}`, import.meta.url)),
    quiet: true,
  });
  dotenv.config({
    path: fileURLToPath(new URL('../../.env', import.meta.url)),
    quiet: true,
  });
}
