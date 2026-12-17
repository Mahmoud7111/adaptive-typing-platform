import { z } from 'zod';
import { loadEnvironmentFiles } from './env-files.js';

function hasProtocol(value, protocols) {
  try {
    return protocols.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function emptyToUndefined(schema) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    schema,
  );
}

export function loadEnvironment() {
  loadEnvironmentFiles();
  return parseEnvironment(process.env);
}

export function parseEnvironment(input) {
  const schema = z.object({
    NODE_ENV: emptyToUndefined(z.enum(['development', 'test', 'production']).default('development')),
    PORT: emptyToUndefined(z.coerce.number().int().min(1).max(65535).default(5000)),
    CLIENT_URL: z.url().refine(value => hasProtocol(value, ['http:', 'https:'])),
    DATABASE_URL: z.url().refine(value => hasProtocol(value, ['postgres:', 'postgresql:'])),
    JWT_SECRET: z.string().min(32).refine(value => value !== 'replace-with-a-generated-local-secret'),
    ARTIFACT_DIR: z.string().default(''),
    CRON_SECRET: z
      .string()
      .default('')
      .refine(value => value === '' || value.length >= 16, {
        message: 'CRON_SECRET must be at least 16 characters when set',
      }),
    SMTP_HOST: emptyToUndefined(z.string().min(1).default('localhost')),
    SMTP_PORT: emptyToUndefined(z.coerce.number().int().min(1).max(65535).default(1025)),
    SMTP_SECURE: emptyToUndefined(z.enum(['auto', 'true', 'false']).default('auto')),
    SMTP_USER: z.string().default(''),
    SMTP_PASSWORD: z.string().default(''),
    MAIL_FROM: emptyToUndefined(z.string().min(1).default('TypeFlow <no-reply@typeflow.local>')),
    LLM_PROVIDER: emptyToUndefined(z.enum(['none', 'openai', 'gemini']).default('none')),
    LLM_API_KEY: z.string().default(''),
    LLM_MODEL: z.string().default(''),
    LLM_BASE_URL: z
      .string()
      .default('')
      .refine(value => value === '' || hasProtocol(value, ['http:', 'https:'])),
    LLM_TIMEOUT_MS: emptyToUndefined(z.coerce.number().int().min(500).max(30000).default(4000)),
    LLM_TOTAL_BUDGET_MS: emptyToUndefined(z.coerce.number().int().min(500).max(60000).default(7000)),
    COOKIE_SAME_SITE: emptyToUndefined(z.enum(['lax', 'strict', 'none']).default('lax')),
    COOKIE_SECURE: emptyToUndefined(z.enum(['auto', 'true', 'false']).default('auto')),
    GOOGLE_CLIENT_ID: z.string().default(''),
    GOOGLE_CLIENT_SECRET: z.string().default(''),
    GOOGLE_CALLBACK_URL: z
      .string()
      .default('')
      .refine(value => value === '' || hasProtocol(value, ['http:', 'https:'])),
  });
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new Error(`Invalid environment: ${[...new Set(result.error.issues.map(issue => issue.path.join('.')))].join(', ')}`);
  }
  return result.data;
}

/**
 * Returns a log-safe snapshot of environment configuration with all secrets removed.
 *
 * @param {object} config Parsed environment configuration.
 * @returns {object} Non-secret operational fields safe for startup diagnostics.
 */
export function redactEnvironment(config = {}) {
  return {
    NODE_ENV: config.NODE_ENV,
    PORT: config.PORT,
    CLIENT_URL: config.CLIENT_URL,
    SMTP_HOST: config.SMTP_HOST,
    SMTP_PORT: config.SMTP_PORT,
    SMTP_SECURE: config.SMTP_SECURE,
    SMTP_AUTH_CONFIGURED: Boolean(config.SMTP_USER && config.SMTP_PASSWORD),
    LLM_PROVIDER: config.LLM_PROVIDER,
    COOKIE_SAME_SITE: config.COOKIE_SAME_SITE,
    COOKIE_SECURE: config.COOKIE_SECURE,
    CRON_CONFIGURED: Boolean(config.CRON_SECRET),
    GOOGLE_OAUTH_CONFIGURED: Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET),
  };
}
