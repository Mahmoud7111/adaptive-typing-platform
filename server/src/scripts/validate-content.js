/**
 * Command-line content validation. It loads the reviewed content bundle,
 * checks every schema/reference/cycle/blocked-word rule and proves a usable
 * fallback for each active lesson group. A non-zero exit code prevents CI and
 * seeding from activating broken content.
 */
import path from 'node:path';
import {
  contentDirectory,
  loadContentBundle,
  validateContentBundle,
} from '../modules/generation/content.js';
import {
  loadReviewedCourses,
  validateReviewedCourses,
} from '../modules/courses/importer.js';

const directory = process.argv[2] ?? contentDirectory;
const { bundle, errors: loadErrors } = await loadContentBundle(directory);
const validation = validateContentBundle(bundle);
const coursesDirectory = path.join(directory, 'courses');
const { courses: loadedCourses, errors: courseLoadErrors } = await loadReviewedCourses(coursesDirectory)
  .catch((error) => (error.code === 'ENOENT' ? { courses: [], errors: [] } : Promise.reject(error)));
const courseValidation = validateReviewedCourses(loadedCourses, bundle);
const errors = [...loadErrors, ...validation.errors, ...courseLoadErrors, ...courseValidation.errors];
const warnings = [...validation.warnings, ...courseValidation.warnings];

console.log(
  `Content ${bundle.version}: ${bundle.keyGroups.length} key groups, `
  + `${bundle.themes.length} themes, ${bundle.wordLists.length} word lists, `
  + `${bundle.blockedWords.length} blocked words, ${loadedCourses.length} reviewed courses`,
);

for (const group of validation.groups) {
  console.log(
    `  group ${group.id} ${group.name}: ${group.strategy} `
    + `(${group.length} characters, ${group.relaxations.length} relaxations)`,
  );
}

for (const course of courseValidation.results) {
  console.log(
    `  course ${course.slug ?? course.file} (${course.versionLabel ?? 'invalid'}): `
    + `${course.ok ? 'valid' : 'invalid'} `
    + `(${course.unitsCount ?? 0} units, ${course.lessonsCount ?? 0} lessons, `
    + `source=${course.source ?? 'missing'}, license=${course.license ?? 'missing'})`,
  );
}

for (const warning of warnings) {
  console.warn(`  warning [${warning.code}] ${warning.path}: ${warning.message}`);
}

if (errors.length > 0) {
  console.error(`Content validation failed with ${errors.length} error(s):`);
  for (const error of errors) {
    console.error(`  [${error.code}] ${error.path}: ${error.message}`);
  }
  process.exitCode = 1;
} else {
  console.log('Content validation passed.');
}
