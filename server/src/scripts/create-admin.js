/**
 * One-off CLI script to provision a single production Admin account.
 *
 * Loads environment variables via `loadEnvironmentFiles()` and prefers
 * `DIRECT_DATABASE_URL || DATABASE_URL`. Reads `ADMIN_EMAIL` and
 * `ADMIN_PASSWORD`, reuses the shared email/password validation and
 * `provisionAdmin` transaction, requires at least 12 characters for the
 * password, and never hardcodes, logs, or persists the raw password.
 */
import dns from 'node:dns';
import { emailSchema, passwordSchema } from '@typeflow/shared';
import { loadEnvironmentFiles } from '../config/env-files.js';
import { createDatabase } from '../db/prisma.js';
import { provisionAdmin } from '../modules/users/service.js';

const MIN_ADMIN_PASSWORD_LENGTH = 12;

/**
 * Resolve and validate the PostgreSQL connection string from the environment.
 * Prefers `DIRECT_DATABASE_URL` for one-off administrative scripts when present.
 * @param {Record<string, string | undefined>} [env=process.env]
 * @returns {string} Validated PostgreSQL connection URL.
 */
export function readDatabaseUrl(env = process.env) {
  const value = env.DIRECT_DATABASE_URL || env.DATABASE_URL;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('DATABASE_URL or DIRECT_DATABASE_URL must be a valid PostgreSQL connection string');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL or DIRECT_DATABASE_URL must use the postgres: or postgresql: protocol');
  }
  return value;
}

/**
 * Validate `ADMIN_EMAIL` and `ADMIN_PASSWORD` using the shared account schemas
 * plus the 12-character minimum for production Admin provisioning.
 * Never includes the raw password in thrown errors.
 * @param {Record<string, string | undefined>} [env=process.env]
 * @returns {{ email: string, password: string }}
 */
export function validateAdminCredentials(env = process.env) {
  const emailResult = emailSchema.safeParse({ email: env.ADMIN_EMAIL ?? '' });
  if (!emailResult.success) {
    throw new Error('ADMIN_EMAIL must be a valid email address');
  }

  const rawPassword = env.ADMIN_PASSWORD ?? '';
  const passwordResult = passwordSchema.safeParse(rawPassword);
  if (!passwordResult.success || rawPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(
      'ADMIN_PASSWORD must be 12-72 bytes and include at least one letter and one number',
    );
  }

  return {
    email: emailResult.data.email,
    password: passwordResult.data,
  };
}

/**
 * Provision one active, email-verified Admin account without modifying any
 * existing account that shares the same email.
 * @param {object} options
 * @param {object} options.database Prisma client or transaction-capable handle.
 * @param {Record<string, string | undefined>} [options.env=process.env]
 * @returns {Promise<object>} Created public user DTO.
 */
export async function createProductionAdmin({ database, env = process.env }) {
  const { email, password } = validateAdminCredentials(env);
  return provisionAdmin(database, {
    email,
    password,
    name: 'Production Admin',
    actorAdminId: null,
  });
}

async function main() {
  loadEnvironmentFiles();
  dns.setDefaultResultOrder('ipv4first');

  const database = createDatabase(readDatabaseUrl(process.env));
  try {
    const created = await createProductionAdmin({ database, env: process.env });
    console.log(`Created verified Admin account: ${created.email} (id: ${created.id})`);
  } finally {
    await database.$disconnect();
  }
}

if (import.meta.main) {
  main().catch((error) => {
    const message = error?.code === 'EMAIL_REGISTERED'
      ? 'An account with ADMIN_EMAIL already exists; no changes were made.'
      : (error?.message || 'Admin provisioning failed');
    console.error(message);
    process.exitCode = 1;
  });
}
