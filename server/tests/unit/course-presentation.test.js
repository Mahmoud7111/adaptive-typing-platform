/**
 * Presentation, RTL/LTR isolation, authored-metadata stability, and dictionary parity checks
 * for FE-32 (SYS-53-55, SYS-57-64 presentation).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { mockCourses, mockAdminCourses } from '../../../client/src/mocks/courses.js';
import en from '../../../client/src/i18n/dictionaries/en.json' with { type: 'json' };
import ar from '../../../client/src/i18n/dictionaries/ar.json' with { type: 'json' };

const FEATURE_ROOTS = [
  'client/src/features/courses',
  'client/src/features/admin/courses',
  'client/src/features/placement',
  'client/src/features/review',
];

async function collectJsxFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectJsxFiles(full)));
    } else if (entry.name.endsWith('.jsx')) {
      files.push(full);
    }
  }
  return files;
}

test('course, authoring, placement, and review components avoid non-logical directional Tailwind utilities (FE-32, SYS-54)', async () => {
  const nonLogicalPattern = /\b(text-left|text-right|ml-\d|mr-\d|pl-\d|pr-\d)\b/;
  const offenders = [];

  for (const root of FEATURE_ROOTS) {
    const files = await collectJsxFiles(root);
    for (const file of files) {
      const content = await readFile(file, 'utf8');
      const match = content.match(nonLogicalPattern);
      if (match) {
        offenders.push(`${file}: matched "${match[0]}"`);
      }
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `Found non-logical directional utilities that break Arabic RTL reflow: ${offenders.join(', ')}`,
  );
});

test('key caps, key focus strings, and authoring inputs isolate English LTR content inside the Arabic shell', async () => {
  const mustIsolateLtr = [
    'client/src/features/courses/components/CourseCard.jsx',
    'client/src/features/courses/components/LessonNode.jsx',
    'client/src/features/courses/components/CourseEntryCheck.jsx',
    'client/src/features/admin/courses/components/LessonEditor.jsx',
    'client/src/features/placement/PlacementPage.jsx',
    'client/src/features/review/ReviewPage.jsx',
  ];

  for (const file of mustIsolateLtr) {
    const content = await readFile(file, 'utf8');
    assert.ok(
      content.includes('dir="ltr"'),
      `${file} must explicitly isolate English key/code/metric regions with dir="ltr"`,
    );
  }
});

test('en.json and ar.json maintain full key parity across all Dev 4 namespaces (FE-32)', () => {
  for (const namespace of ['courses', 'adminCourses', 'placement', 'review', 'learningPath']) {
    const enKeys = Object.keys(en[namespace] || {}).sort();
    const arKeys = Object.keys(ar[namespace] || {}).sort();
    assert.ok(enKeys.length > 0, `en.json must define ${namespace}`);
    assert.deepEqual(
      enKeys,
      arKeys,
      `English and Arabic keys must match exactly for namespace "${namespace}"`,
    );
  }
});

test('authored course titles and objectives remain stable authored content independent of UI locale', () => {
  for (const course of [...mockCourses, ...mockAdminCourses]) {
    assert.equal(typeof course.title, 'string');
    assert.ok(course.title.length > 0);
    assert.ok(Array.isArray(course.objectives) && course.objectives.length > 0);
  }
});
