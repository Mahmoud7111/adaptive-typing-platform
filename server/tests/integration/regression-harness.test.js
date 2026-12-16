/**
 * BE-10 core regression integration suite against the guarded `typeflow_test`
 * PostgreSQL database (SYS-6, SYS-30–32, SYS-46–49):
 * - Atomic rollback on mid-transaction failure leaves zero partial XP/log/session writes,
 *   and subsequent retry commits cleanly once.
 * - Cross-user ownership denial, role enforcement, and CSRF protection on state changes.
 * - Concurrent two-session submission for the same student preserves total XP without lost updates.
 * - Identical retry returns the exact saved result; conflicting retry returns 409.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionService } from '../../src/modules/sessions/service.js';
import {
  buildTypingSubmission,
  createFailureInjectingClient,
  withIsolatedDatabaseFixture,
} from '../fixtures/sessions.js';

test('BE-10 mid-transaction failure rolls back XP, daily activity, and logs atomically, then retry succeeds once', async () =>
  withIsolatedDatabaseFixture('be10-rollback', async ({
    database,
    createUser,
    login,
    advance,
    now,
  }) => {
    const student = await createUser({ name: 'Rollback Learner' });
    const { agent, csrfToken } = await login(student);

    const started = await agent
      .post('/api/v1/sessions')
      .set('X-CSRF-Token', csrfToken)
      .send({ mode: 'practice' })
      .expect(201);

    const payload = buildTypingSubmission(started.body.text, { stepMs: 200 });
    advance(payload.finishTimeMs + 1000);

    // Inject a fault at the final typingSession.update inside submit()'s Serializable transaction.
    const { proxy } = createFailureInjectingClient(database, {
      model: 'typingSession',
      method: 'update',
      failOnCall: 1,
      error: new Error('Simulated commit failure'),
    });
    const faultyService = createSessionService({
      database: proxy,
      now,
      random: () => 0.15,
    });

    await assert.rejects(
      faultyService.submit(student.id, started.body.sessionId, payload),
      /Simulated commit failure/,
    );

    // Confirm every side effect rolled back cleanly.
    const userAfterFault = await database.user.findUnique({
      where: { id: student.id },
    });
    const sessionAfterFault = await database.typingSession.findUnique({
      where: { id: started.body.sessionId },
    });
    assert.equal(userAfterFault.xp, 0);
    assert.equal(userAfterFault.streak, 0);
    assert.equal(sessionAfterFault.status, 'created');
    assert.equal(sessionAfterFault.result, null);
    assert.equal(
      await database.keystrokeLog.count({
        where: { sessionId: started.body.sessionId },
      }),
      0,
    );
    assert.equal(
      await database.dailyActivity.count({ where: { userId: student.id } }),
      0,
    );

    // Retrying the identical payload through the real HTTP endpoint now commits once.
    const committed = await agent
      .post(`/api/v1/sessions/${started.body.sessionId}/submit`)
      .set('X-CSRF-Token', csrfToken)
      .send(payload)
      .expect(200);
    assert.equal(committed.body.status, 'completed');
    assert.ok(committed.body.xpEarned > 0);

    // Identical retry returns exact saved result; conflicting payload returns 409.
    const duplicate = await agent
      .post(`/api/v1/sessions/${started.body.sessionId}/submit`)
      .set('X-CSRF-Token', csrfToken)
      .send(payload)
      .expect(200);
    assert.deepEqual(duplicate.body, committed.body);

    const conflicting = buildTypingSubmission(started.body.text, {
      stepMs: 200,
      mistakeIndex: 1,
      mistakeChar: started.body.text[1] === 'z' ? 'q' : 'z',
    });
    await agent
      .post(`/api/v1/sessions/${started.body.sessionId}/submit`)
      .set('X-CSRF-Token', csrfToken)
      .send(conflicting)
      .expect(409);
  }));

test('BE-10 ownership, CSRF, and concurrent two-session submissions remain isolated and lossless', async () =>
  withIsolatedDatabaseFixture('be10-concurrency', async ({
    database,
    createUser,
    login,
    advance,
    now,
  }) => {
    const owner = await createUser({ name: 'Owner Student' });
    const other = await createUser({ name: 'Other Student' });

    const ownerAuth = await login(owner);
    const otherAuth = await login(other);

    // Start two independent practice sessions for the same student.
    const first = (
      await ownerAuth.agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', ownerAuth.csrfToken)
        .send({ mode: 'practice' })
        .expect(201)
    ).body;
    const second = (
      await ownerAuth.agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', ownerAuth.csrfToken)
        .send({ mode: 'practice' })
        .expect(201)
    ).body;

    const firstPayload = buildTypingSubmission(first.text, { stepMs: 200 });
    const secondPayload = buildTypingSubmission(second.text, { stepMs: 200 });
    advance(
      Math.max(firstPayload.finishTimeMs, secondPayload.finishTimeMs) + 1000,
    );

    // Missing CSRF is rejected with 403; another student's access is denied with 404.
    await ownerAuth.agent
      .post(`/api/v1/sessions/${first.sessionId}/submit`)
      .send(firstPayload)
      .expect(403);
    await otherAuth.agent
      .get(`/api/v1/sessions/${first.sessionId}`)
      .expect(404);
    await otherAuth.agent
      .post(`/api/v1/sessions/${first.sessionId}/submit`)
      .set('X-CSRF-Token', otherAuth.csrfToken)
      .send(firstPayload)
      .expect(404);

    // Submit both owned sessions concurrently and confirm lossless XP aggregation.
    const service = createSessionService({
      database,
      now,
      random: () => 0.15,
    });
    const [resultOne, resultTwo] = await Promise.all([
      service.submit(owner.id, first.sessionId, firstPayload),
      service.submit(owner.id, second.sessionId, secondPayload),
    ]);

    const finalOwner = await database.user.findUnique({
      where: { id: owner.id },
    });
    assert.equal(finalOwner.xp, resultOne.xpEarned + resultTwo.xpEarned);
    assert.equal(
      await database.keystrokeLog.count({
        where: { session: { userId: owner.id } },
      }),
      2,
    );
  }));
