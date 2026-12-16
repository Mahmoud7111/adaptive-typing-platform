/**
 * BE-10 test-harness verification suite:
 * - Proves dynamic unit and integration discovery finds every `*.test.js` file
 *   and reports explicit file counts/names.
 * - Proves an intentional failing new-test fixture fails execution with a non-zero exit code.
 * - Proves unsafe database targets (dev, remote, malformed, production) are refused.
 * - Verifies shared session/course fixtures and deterministic failure injection.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  discoverTestFiles,
  formatDiscoveryReport,
  runDiscoveredTests,
} from '../../../scripts/test-discovery.js';
import { assertLocalDatabase } from '../../../scripts/database-target.js';
import {
  buildCorrectedPausedSubmission,
  buildTypingSubmission,
  createFailureInjectingClient,
} from '../fixtures/sessions.js';
import {
  LEARNER_SKILL_PROFILES,
  buildFoundationalCourseUnits,
} from '../fixtures/courses.js';

test('BE-10 discovery includes every unit and integration test file and formats counts explicitly', () => {
  const unitFiles = discoverTestFiles([
    'server/tests/unit',
    'client/tests/unit',
  ]);
  const integrationFiles = discoverTestFiles(['server/tests/integration']);

  assert.ok(unitFiles.includes('server/tests/unit/test-harness.test.js'));
  assert.ok(unitFiles.includes('server/tests/unit/foundation.test.js'));
  assert.ok(unitFiles.includes('client/tests/unit/typing-recorder.test.js'));

  assert.ok(integrationFiles.includes('server/tests/integration/database.test.js'));
  assert.ok(integrationFiles.includes('server/tests/integration/features.test.js'));
  assert.ok(integrationFiles.includes('server/tests/integration/session-modes.test.js'));
  assert.ok(integrationFiles.includes('server/tests/integration/course-enrollment.test.js'));
  assert.ok(integrationFiles.includes('server/tests/integration/generation.test.js'));
  assert.ok(integrationFiles.includes('server/tests/integration/regression-harness.test.js'));

  const manifest = formatDiscoveryReport('integration', integrationFiles);
  assert.match(manifest, /discovered \d+ test files/);
  assert.match(manifest, /regression-harness\.test\.js/);
});

test('BE-10 intentional failing new-test fixture is automatically discovered and fails the runner', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'typeflow-be10-'));
  try {
    const suiteDir = join(tempRoot, 'server', 'tests', 'integration');
    mkdirSync(suiteDir, { recursive: true });

    // A passing test alongside an intentionally failing newly-added fixture.
    writeFileSync(
      join(suiteDir, '01-passing.test.js'),
      "import test from 'node:test'; import assert from 'node:assert/strict'; test('ok', () => { assert.equal(1, 1); });\n",
    );
    writeFileSync(
      join(suiteDir, '02-intentional-failure.test.js'),
      "import test from 'node:test'; import assert from 'node:assert/strict'; test('intentional failure', () => { assert.equal(1, 2); });\n",
    );

    // Strip inherited NODE_TEST_CONTEXT so the child Node process runs its own
    // test runner rather than skipping files as a recursive nested test invocation.
    const childEnv = { ...process.env };
    delete childEnv.NODE_TEST_CONTEXT;

    const outcome = runDiscoveredTests({
      label: 'synthetic-ci-check',
      directories: ['server/tests/integration'],
      rootDir: tempRoot,
      env: childEnv,
      silent: true,
    });

    assert.deepEqual(outcome.files, [
      'server/tests/integration/01-passing.test.js',
      'server/tests/integration/02-intentional-failure.test.js',
    ]);
    assert.notEqual(outcome.status, 0);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('BE-10 empty test discovery throws instead of reporting a false green pass', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'typeflow-be10-empty-'));
  try {
    assert.throws(
      () =>
        runDiscoveredTests({
          label: 'empty-suite',
          directories: ['nonexistent-dir'],
          rootDir: tempRoot,
          silent: true,
        }),
      /No test files discovered/,
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('BE-10 database guard refuses development, remote, non-postgres, and mismatched database targets', () => {
  const unsafeTargets = [
    undefined,
    '',
    'postgresql://typeflow:pass@localhost:5432/typeflow_dev',
    'postgresql://typeflow:pass@db.production.example:5432/typeflow_test',
    'postgresql://typeflow:pass@10.0.0.5:5432/typeflow_test',
    'mysql://localhost:3306/typeflow_test',
    'postgresql://localhost:5432/other_db',
  ];

  for (const target of unsafeTargets) {
    assert.throws(() => assertLocalDatabase(target, 'typeflow_test'));
  }

  for (const safeTarget of [
    'postgresql://typeflow:pass@localhost:5432/typeflow_test?schema=public',
    'postgresql://typeflow:pass@127.0.0.1:55432/typeflow_test',
    'postgres://typeflow:pass@[::1]:5432/typeflow_test',
  ]) {
    assert.equal(assertLocalDatabase(safeTarget, 'typeflow_test'), safeTarget);
  }
});

test('BE-10 shared session/course fixtures and failure-injection proxy behave deterministically', async () => {
  const submission = buildTypingSubmission('asdf', { stepMs: 250 });
  assert.equal(submission.events.length, 4);
  assert.equal(submission.finishTimeMs, 750);

  const corrected = buildCorrectedPausedSubmission('asdf jkl;', {
    stepMs: 200,
    pauseMs: 1000,
  });
  assert.ok(corrected.events.some((event) => event.type === 'backspace'));
  assert.ok(corrected.events.some((event) => event.type === 'pause'));
  assert.ok(corrected.events.some((event) => event.type === 'resume'));

  const units = buildFoundationalCourseUnits('sample');
  assert.equal(units.length, 2);
  assert.equal(units[0].lessons[0].id, 'sample-l1');
  assert.equal(LEARNER_SKILL_PROFILES.novice.keyStats.length, 0);
  assert.equal(LEARNER_SKILL_PROFILES.experiencedHomeRow.keyStats.length, 7);

  // Verify failure injection intercepts the target method inside $transaction and allows retry.
  let persisted = false;
  const fakeDb = {
    async $transaction(fn) {
      return fn(this);
    },
    typingSession: {
      async update() {
        persisted = true;
        return { status: 'completed' };
      },
    },
  };

  const { proxy, getCallCount } = createFailureInjectingClient(fakeDb, {
    model: 'typingSession',
    method: 'update',
    failOnCall: 1,
    error: new Error('Simulated mid-transaction database fault'),
  });

  await assert.rejects(
    proxy.$transaction((tx) => tx.typingSession.update()),
    /Simulated mid-transaction database fault/,
  );
  assert.equal(persisted, false);
  assert.equal(getCallCount(), 1);

  const retryOutcome = await proxy.$transaction((tx) =>
    tx.typingSession.update(),
  );
  assert.equal(retryOutcome.status, 'completed');
  assert.equal(persisted, true);
  assert.equal(getCallCount(), 2);
});
