/**
 * Reviewed course content loader, validator, and non-destructive importer (BE-15, SYS-57–64).
 *
 * Reads team-reviewed JSON files from `server/prisma/content/courses/`, validates every
 * file's schema, source/license attribution, final checkpoint criteria, DAG prerequisites,
 * and fallback alphabet feasibility using the exact BE-12 `validateCourseDraft` validator,
 * and imports only missing `(course, versionLabel)` snapshots without ever overwriting
 * existing authored or published course versions.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  adminUnitAuthoringSchema,
  courseLevelSchema,
  courseTopicSchema,
} from '@typeflow/shared';
import { validateCourseDraft } from './validator.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

/** Default filesystem directory containing reviewed starter course JSON files. */
export const coursesContentDirectory = path.resolve(
  currentDirectory,
  '../../../prisma/content/courses',
);

/** Schema for reviewed starter course JSON files under `server/prisma/content/courses/`. */
export const reviewedCourseFileSchema = z
  .object({
    slug: z
      .string()
      .min(1)
      .regex(/^[a-z0-9-]+$/, 'Slug must consist of lowercase letters, numbers, and hyphens'),
    versionLabel: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1),
    level: courseLevelSchema,
    topic: courseTopicSchema,
    estimatedHours: z.number().positive(),
    keyFocus: z.string().min(1),
    tags: z.array(z.string().min(1)).default([]),
    source: z.string().min(1, 'Reviewed course must record its content source'),
    license: z.string().min(1, 'Reviewed course must record its content license'),
    contentVersion: z.string().min(1).default('content-v1'),
    reviewedBy: z.string().min(1).optional(),
    prerequisites: z.array(z.string().min(1)).default([]),
    objectives: z.array(z.string().min(1)).min(1),
    units: z.array(adminUnitAuthoringSchema).min(1),
  })
  .strict();

/**
 * Load all reviewed `*.json` course definitions from `directory` in deterministic order.
 *
 * @param {string} [directory=coursesContentDirectory] Directory containing course JSON files.
 * @returns {Promise<{ courses: Array<{ file: string, data: object }>, errors: Array<{ code: string, path: string, message: string }> }>}
 */
export async function loadReviewedCourses(directory = coursesContentDirectory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const jsonFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const courses = [];
  const errors = [];

  for (const file of jsonFiles) {
    const fullPath = path.join(directory, file);
    try {
      const raw = await readFile(fullPath, 'utf8');
      const parsed = JSON.parse(raw);
      courses.push({ file, data: parsed });
    } catch (error) {
      errors.push({
        code: 'INVALID_JSON',
        path: `courses/${file}`,
        message: `Failed to parse reviewed course file ${file}: ${error.message}`,
      });
    }
  }

  return { courses, errors };
}

/**
 * Validate loaded reviewed course files against the file schema, source/license
 * requirements, unique `(slug, versionLabel)` identity, final checkpoint presence,
 * and BE-12's `validateCourseDraft` graph/feasibility checks.
 *
 * @param {Array<{ file: string, data: object }>} loadedCourses Raw loaded course entries.
 * @param {object} [content={}] Optional content bundle ({ themes, wordLists }) for feasibility checks.
 * @returns {{ ok: boolean, courses: Array<object>, results: Array<object>, errors: Array<object>, warnings: Array<object> }}
 */
export function validateReviewedCourses(loadedCourses, content = {}) {
  const errors = [];
  const warnings = [];
  const validCourses = [];
  const results = [];
  const seenVersions = new Set();

  for (const entry of loadedCourses) {
    const filePath = `courses/${entry.file}`;
    const parsed = reviewedCourseFileSchema.safeParse(entry.data);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({
          code: 'INVALID_COURSE_SCHEMA',
          path: `${filePath}.${issue.path.join('.') || 'root'}`,
          message: issue.message,
        });
      }
      results.push({ file: entry.file, ok: false });
      continue;
    }

    const course = parsed.data;
    const versionKey = `${course.slug}@${course.versionLabel}`;
    if (seenVersions.has(versionKey)) {
      errors.push({
        code: 'DUPLICATE_COURSE_VERSION',
        path: filePath,
        message: `Duplicate reviewed course version "${versionKey}".`,
      });
      results.push({ file: entry.file, slug: course.slug, ok: false });
      continue;
    }
    seenVersions.add(versionKey);

    // Run the canonical BE-12 graph, prerequisite, attainability, and fallback validator.
    const graphValidation = validateCourseDraft(course, content);
    for (const issue of graphValidation.issues) {
      const target = issue.severity === 'error' ? errors : warnings;
      target.push({
        code: issue.code,
        path: issue.nodeId ? `${filePath}#${issue.nodeId}` : filePath,
        message: issue.message,
      });
    }

    // Reviewed starter courses must conclude with an explicit criteria-backed checkpoint.
    const orderedUnits = [...course.units].sort((a, b) => a.unitIndex - b.unitIndex);
    const lastUnit = orderedUnits.at(-1);
    const orderedLessons = lastUnit
      ? [...lastUnit.lessons].sort((a, b) => a.lessonIndex - b.lessonIndex)
      : [];
    const finalLesson = orderedLessons.at(-1);
    const hasFinalCheckpoint =
      finalLesson?.type === 'checkpoint' &&
      typeof finalLesson.completionCriteria?.minAccuracy === 'number';

    if (!hasFinalCheckpoint) {
      errors.push({
        code: 'MISSING_FINAL_CHECKPOINT',
        path: filePath,
        message: `Reviewed course "${course.slug}" must end with a checkpoint lesson defining explicit completionCriteria.`,
      });
    }

    const courseOk = graphValidation.valid && hasFinalCheckpoint;
    results.push({
      file: entry.file,
      slug: course.slug,
      versionLabel: course.versionLabel,
      unitsCount: course.units.length,
      lessonsCount: course.units.reduce((sum, u) => sum + u.lessons.length, 0),
      source: course.source,
      license: course.license,
      ok: courseOk,
    });

    if (courseOk) {
      validCourses.push(course);
    }
  }

  return {
    ok: errors.length === 0,
    courses: validCourses,
    results,
    errors,
    warnings,
  };
}

/**
 * Validate and idempotently import reviewed courses into PostgreSQL.
 *
 * Fails closed before writing anything if any course file fails validation.
 * Preserves existing Course IDs and published/authored CourseVersion snapshots:
 * if `(courseId, versionLabel)` already exists, it is skipped untouched.
 *
 * @param {object} database Prisma client connected to target database.
 * @param {object} [options={}] Optional directory, content bundle, and clock overrides.
 * @returns {Promise<{ createdCount: number, skippedCount: number, importedSlugs: string[], skippedSlugs: string[] }>}
 */
export async function importReviewedCourses(
  database,
  {
    directory = coursesContentDirectory,
    content = {},
    now = () => new Date(),
  } = {},
) {
  const { courses: loaded, errors: loadErrors } = await loadReviewedCourses(directory);
  const validation = validateReviewedCourses(loaded, content);
  const allErrors = [...loadErrors, ...validation.errors];

  if (allErrors.length > 0) {
    const summary = allErrors.map((e) => `[${e.code}] ${e.path}: ${e.message}`).join('; ');
    throw new Error(`Reviewed course import aborted due to validation errors: ${summary}`);
  }

  let createdCount = 0;
  let skippedCount = 0;
  const importedSlugs = [];
  const skippedSlugs = [];

  for (const item of validation.courses) {
    const course = await database.course.upsert({
      where: { slug: item.slug },
      update: {},
      create: { slug: item.slug },
    });

    const existingVersion = await database.courseVersion.findUnique({
      where: {
        courseId_versionLabel: {
          courseId: course.id,
          versionLabel: item.versionLabel,
        },
      },
    });

    // Preserve published snapshots and admin-authored edits; never overwrite existing versions.
    if (existingVersion) {
      skippedCount += 1;
      skippedSlugs.push(item.slug);
      continue;
    }

    await database.courseVersion.create({
      data: {
        courseId: course.id,
        versionLabel: item.versionLabel,
        title: item.title,
        description: item.description,
        level: item.level,
        topic: item.topic,
        status: 'published',
        estimatedHours: item.estimatedHours,
        keyFocus: item.keyFocus,
        tags: item.tags,
        prerequisites: item.prerequisites,
        objectives: item.objectives,
        units: item.units,
        publishedAt: now(),
      },
    });
    createdCount += 1;
    importedSlugs.push(item.slug);
  }

  return {
    createdCount,
    skippedCount,
    importedSlugs,
    skippedSlugs,
  };
}
