/**
 * Production-safe course content seeder.
 *
 * Imports only reviewed course content, starter key groups, and the immutable
 * starter settings version. It never creates Admin, Student, or demo accounts;
 * those must be provisioned separately. Safe to re-run: existing content and
 * published course versions are preserved.
 */
import dns from 'node:dns';
import { loadEnvironmentFiles } from '../config/env-files.js';
import { createDatabase } from '../db/prisma.js';
import { seedStarter } from '../modules/settings/starter.js';
import { getValidatedContent } from '../modules/generation/content.js';
import { importReviewedCourses } from '../modules/courses/importer.js';

loadEnvironmentFiles();

/**
 * Read and validate the PostgreSQL connection string from the environment.
 * Prefers `DIRECT_DATABASE_URL` for one-off script connections when provided.
 * @returns {string} Validated PostgreSQL connection URL.
 */
function readDatabaseUrl() {
  const value = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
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
 * Validate the content bundle, seed starter key groups/settings, and import
 * reviewed courses without creating any user accounts.
 *
 * @param {object} database Prisma client connected to the target database.
 * @returns {Promise<{contentVersion: string, keyGroups: number, createdCount: number, skippedCount: number, importedSlugs: string[], skippedSlugs: string[]}>}
 */
export async function seedCourseContent(database) {
  // Validate and refresh the content bundle first so starter seeding uses it.
  const content = await getValidatedContent({ refresh: true });
  await seedStarter(database);
  const courses = await importReviewedCourses(database, { content });

  return {
    contentVersion: content.version,
    keyGroups: content.keyGroups.length,
    createdCount: courses.createdCount,
    skippedCount: courses.skippedCount,
    importedSlugs: courses.importedSlugs,
    skippedSlugs: courses.skippedSlugs,
  };
}

// Prefer IPv4 so hosted database connections do not stall on broken IPv6 routes.
dns.setDefaultResultOrder('ipv4first');

const database = createDatabase(readDatabaseUrl());
try {
  const summary = await seedCourseContent(database);
  console.log(
    `Content seed complete: ${summary.keyGroups} key groups, `
    + `${summary.createdCount} course version(s) created, `
    + `${summary.skippedCount} already present `
    + `(content ${summary.contentVersion}). No user accounts were created.`,
  );
} finally {
  await database.$disconnect();
}
