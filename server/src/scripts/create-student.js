/**
 * One-off CLI script to provision a verified Student account (e.g. for portfolio
 * testing before SMTP email verification is configured).
 *
 * Loads environment variables via `loadEnvironmentFiles()` and prefers
 * `DIRECT_DATABASE_URL || DATABASE_URL`. Reads `STUDENT_EMAIL`, `STUDENT_PASSWORD`,
 * and optional `STUDENT_NAME` / `SEED_SAMPLE_DATA=true`, reuses shared validation,
 * and never hardcodes or logs the raw password.
 */
import dns from 'node:dns';
import bcrypt from 'bcrypt';
import { emailSchema, passwordSchema } from '@typeflow/shared';
import { loadEnvironmentFiles } from '../config/env-files.js';
import { createDatabase } from '../db/prisma.js';
import { transaction } from '../db/transaction.js';
import { publicUser } from '../modules/users/dto.js';
import { ensureKeyProgress } from '../modules/stats/service.js';
import { readDatabaseUrl } from './create-admin.js';

/**
 * Validate `STUDENT_EMAIL` and `STUDENT_PASSWORD` using the shared account schemas.
 * Never includes the raw password in thrown errors.
 * @param {Record<string, string | undefined>} [env=process.env]
 * @returns {{ email: string, password: string, name: string }}
 */
export function validateStudentCredentials(env = process.env) {
  const emailResult = emailSchema.safeParse({ email: env.STUDENT_EMAIL ?? '' });
  if (!emailResult.success) {
    throw new Error('STUDENT_EMAIL must be a valid email address');
  }

  const rawPassword = env.STUDENT_PASSWORD ?? '';
  const passwordResult = passwordSchema.safeParse(rawPassword);
  if (!passwordResult.success) {
    throw new Error(
      'STUDENT_PASSWORD must be 8-72 bytes and include at least one letter and one number',
    );
  }

  const rawName = typeof env.STUDENT_NAME === 'string' ? env.STUDENT_NAME.trim() : '';
  const name = rawName.length > 0 ? rawName.slice(0, 100) : 'Demo Student';

  return {
    email: emailResult.data.email,
    password: passwordResult.data,
    name,
  };
}

/**
 * Provision one active, email-verified Student account without modifying any
 * existing account that shares the same email. Optionally seeds starter
 * KeyStat rows and a published course enrollment when `SEED_SAMPLE_DATA=true`.
 * @param {object} options
 * @param {object} options.database Prisma client or transaction-capable handle.
 * @param {Record<string, string | undefined>} [options.env=process.env]
 * @param {() => Date} [options.now]
 * @returns {Promise<object>} Created public user DTO.
 */
export async function createVerifiedStudent({
  database,
  env = process.env,
  now = () => new Date(),
}) {
  const { email, password, name } = validateStudentCredentials(env);
  const passwordHash = await bcrypt.hash(password, 10);
  const instant = now();
  const withSampleData = String(env.SEED_SAMPLE_DATA ?? '').toLowerCase() === 'true';

  return transaction(database, async (tx) => {
    let created;
    try {
      created = await tx.user.create({
        data: {
          email,
          passwordHash,
          name,
          role: 'STUDENT',
          isActive: true,
          emailVerifiedAt: instant,
          ...(withSampleData ? { xp: 320, level: 1, streak: 2, placementDone: true } : {}),
        },
      });
    } catch (error) {
      if (error?.code === 'P2002') {
        const conflict = new Error('Email already registered');
        conflict.code = 'EMAIL_REGISTERED';
        conflict.status = 409;
        throw conflict;
      }
      throw error;
    }

    if (withSampleData && tx.keyGroup?.findMany) {
      await ensureKeyProgress(tx, created.id);
      if (tx.courseVersion?.findFirst && tx.courseEnrollment?.createMany) {
        const published = await tx.courseVersion.findFirst({
          where: { status: 'published' },
          orderBy: { publishedAt: 'desc' },
        });
        if (published) {
          await tx.courseEnrollment.createMany({
            data: [{
              userId: created.id,
              courseId: published.courseId,
              courseVersionId: published.id,
              status: 'active',
            }],
            skipDuplicates: true,
          });
        }
      }
    }

    return publicUser(created);
  });
}

async function main() {
  loadEnvironmentFiles();
  dns.setDefaultResultOrder('ipv4first');

  const database = createDatabase(readDatabaseUrl(process.env));
  try {
    const created = await createVerifiedStudent({ database, env: process.env });
    console.log(`Created verified Student account: ${created.email} (id: ${created.id})`);
  } finally {
    await database.$disconnect();
  }
}

if (import.meta.main) {
  main().catch((error) => {
    const message = error?.code === 'EMAIL_REGISTERED'
      ? 'An account with STUDENT_EMAIL already exists; no changes were made.'
      : (error?.message || 'Student provisioning failed');
    console.error(message);
    process.exitCode = 1;
  });
}
