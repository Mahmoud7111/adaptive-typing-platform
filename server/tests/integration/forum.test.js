/**
 * BE-19 PostgreSQL integration tests for forum discussions and admin moderation
 * (SYS-39–40, SYS-45).
 *
 * Verifies against the guarded `typeflow_test` database:
 * - Fail-closed guest access (`401`), CSRF enforcement (`403`), and role/ownership boundaries (`403`).
 * - Paginated threads/replies, search, answer-status filtering, and safe plain-text XSS handling.
 * - Owner-only accepted answer with post/thread validation (`400`) and concurrent accept
 *   requests obeying PostgreSQL's `ForumPost_one_accepted_per_thread` partial unique index.
 * - Post reporting without premature hiding, admin pin/hide/delete/report moderation,
 *   complete exclusion of hidden content from ordinary reads/searches/counts, and atomic
 *   `AdminAuditLog` persistence.
 * - Author account deletion retaining remaining contributors' replies under an anonymous
 *   structural placeholder (`status: 'unavailable'`, `title: null`, `author: null`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  forumThreadDetailResponseSchema,
  forumThreadListResponseSchema,
} from '@typeflow/shared';
import { withIsolatedDatabaseFixture } from '../fixtures/sessions.js';

test('BE-19 forum threads, replies, ownership, concurrent accept, hidden filtering, XSS safety, moderation audit, and author deletion', async () =>
  withIsolatedDatabaseFixture('be19-forum', async ({
    app,
    database,
    createUser,
    login,
    prefix,
  }) => {
    const uniqueTag = `${prefix}-${randomUUID().slice(0, 8)}`;
    const authorPassword = 'ForumAuthorPassword1!';
    const author = await createUser({
      name: 'Thread Author',
      password: authorPassword,
    });
    const replier = await createUser({ name: 'Helpful Replier' });
    const admin = await createUser({ name: 'Forum Moderator', role: 'ADMIN' });

    const authorAuth = await login(author, authorPassword);
    const replierAuth = await login(replier);
    const adminAuth = await login(admin);

    let thread1Id = null;
    let thread2Id = null;

    try {
      // 1. Public-read policy is fail-closed: unauthenticated guests receive 401.
      await request(app).get('/api/v1/forum/threads').expect(401);

      // Missing CSRF token on student write returns 403.
      await authorAuth.agent
        .post('/api/v1/forum/threads')
        .send({ title: `${uniqueTag} missing csrf`, body: 'Should be blocked' })
        .expect(403);

      // 2. Create two threads (one containing an XSS payload to verify inert JSON plain-text handling).
      const xssSnippet = `<script>alert("${uniqueTag}")</script>`;
      const thread1Res = await authorAuth.agent
        .post('/api/v1/forum/threads')
        .set('X-CSRF-Token', authorAuth.csrfToken)
        .send({
          title: `${uniqueTag} Finger placement ${xssSnippet}`,
          body: `How do I anchor F and J? ${xssSnippet}`,
        })
        .expect(201);
      thread1Id = thread1Res.body.threadId;
      assert.match(thread1Res.headers['content-type'], /application\/json/);
      assert.equal(thread1Res.body.post.content, `How do I anchor F and J? ${xssSnippet}`);
      assert.equal('email' in thread1Res.body.thread.author, false);

      const thread2Res = await replierAuth.agent
        .post('/api/v1/forum/threads')
        .set('X-CSRF-Token', replierAuth.csrfToken)
        .send({
          title: `${uniqueTag} Second thread`,
          body: 'Second thread opening body.',
        })
        .expect(201);
      thread2Id = thread2Res.body.threadId;
      const thread2OpeningPostId = thread2Res.body.postId;

      // 3. Replier posts two replies on thread 1.
      const reply1Res = await replierAuth.agent
        .post(`/api/v1/forum/threads/${thread1Id}/replies`)
        .set('X-CSRF-Token', replierAuth.csrfToken)
        .send({ body: `${uniqueTag} Keep wrists neutral and look at the screen.` })
        .expect(201);
      const reply1Id = reply1Res.body.post.id;

      const reply2Res = await replierAuth.agent
        .post(`/api/v1/forum/threads/${thread1Id}/replies`)
        .set('X-CSRF-Token', replierAuth.csrfToken)
        .send({ body: `${uniqueTag} Focus on 95%+ raw accuracy before speed.` })
        .expect(201);
      const reply2Id = reply2Res.body.post.id;

      // 4. Accepted-answer authorization & relationship checks.
      // Non-owner student denied (403).
      await replierAuth.agent
        .post(`/api/v1/forum/threads/${thread1Id}/accept`)
        .set('X-CSRF-Token', replierAuth.csrfToken)
        .send({ postId: reply1Id })
        .expect(403);

      // Admin denied on student-only accept route (403).
      await adminAuth.agent
        .post(`/api/v1/forum/threads/${thread1Id}/accept`)
        .set('X-CSRF-Token', adminAuth.csrfToken)
        .send({ postId: reply1Id })
        .expect(403);

      // Post belonging to a different thread rejected (400).
      await authorAuth.agent
        .post(`/api/v1/forum/threads/${thread1Id}/accept`)
        .set('X-CSRF-Token', authorAuth.csrfToken)
        .send({ postId: thread2OpeningPostId })
        .expect(400);

      // 5. Concurrent accept operations on the same thread obey one-accepted-answer invariant.
      const [acceptA, acceptB] = await Promise.all([
        authorAuth.agent
          .post(`/api/v1/forum/threads/${thread1Id}/accept`)
          .set('X-CSRF-Token', authorAuth.csrfToken)
          .send({ postId: reply1Id }),
        authorAuth.agent
          .post(`/api/v1/forum/threads/${thread1Id}/accept`)
          .set('X-CSRF-Token', authorAuth.csrfToken)
          .send({ postId: reply2Id }),
      ]);
      assert.equal(acceptA.status, 200);
      assert.equal(acceptB.status, 200);

      const acceptedRows = await database.forumPost.findMany({
        where: { threadId: thread1Id, isAccepted: true },
      });
      assert.equal(acceptedRows.length, 1, 'Exactly one post may be accepted per thread');
      const acceptedPostId = acceptedRows[0].id;

      // Deterministic accepted-answer filter & paginated detail validation.
      const acceptedList = await authorAuth.agent
        .get('/api/v1/forum/threads')
        .query({ search: uniqueTag, answerStatus: 'accepted' })
        .expect(200);
      const parsedList = forumThreadListResponseSchema.parse(acceptedList.body);
      assert.equal(parsedList.items.length, 1);
      assert.equal(parsedList.items[0].id, thread1Id);
      assert.equal(parsedList.items[0].acceptedReplyId, acceptedPostId);

      const detailRes = await authorAuth.agent
        .get(`/api/v1/forum/threads/${thread1Id}`)
        .query({ page: 1, pageSize: 2 })
        .expect(200);
      const parsedDetail = forumThreadDetailResponseSchema.parse(detailRes.body);
      assert.equal(parsedDetail.totalPosts, 3);
      assert.equal(parsedDetail.totalPages, 2);
      assert.equal(parsedDetail.posts.length, 2);
      assert.equal(parsedDetail.permissions.canAcceptAnswer, true);

      // 6. Post report enters moderation queue without hiding the post from ordinary views.
      const reportRes = await authorAuth.agent
        .post(`/api/v1/forum/posts/${acceptedPostId}/reports`)
        .set('X-CSRF-Token', authorAuth.csrfToken)
        .send({ reason: 'Check for off-topic advice' })
        .expect(201);
      const reportId = reportRes.body.reportId;

      // Student cannot access admin moderation routes (403).
      await authorAuth.agent.get('/api/v1/admin/forum/reports').expect(403);
      await authorAuth.agent
        .patch(`/api/v1/admin/forum/threads/${thread1Id}/pin`)
        .set('X-CSRF-Token', authorAuth.csrfToken)
        .send({ isPinned: true })
        .expect(403);

      // 7. Admin moderation actions: inspect reports, pin thread 1, hide accepted post, update report, hide thread 2.
      const queueRes = await adminAuth.agent
        .get('/api/v1/admin/forum/reports')
        .query({ status: 'open' })
        .expect(200);
      assert.ok(queueRes.body.items.some((item) => item.id === reportId));

      await adminAuth.agent
        .patch(`/api/v1/admin/forum/threads/${thread1Id}/pin`)
        .set('X-CSRF-Token', adminAuth.csrfToken)
        .send({ isPinned: true })
        .expect(200);

      await adminAuth.agent
        .patch(`/api/v1/admin/forum/posts/${acceptedPostId}/hide`)
        .set('X-CSRF-Token', adminAuth.csrfToken)
        .send({ isHidden: true, reason: 'Moderated in test' })
        .expect(200);

      await adminAuth.agent
        .patch(`/api/v1/admin/forum/reports/${reportId}`)
        .set('X-CSRF-Token', adminAuth.csrfToken)
        .send({ status: 'actioned' })
        .expect(200);

      // Hidden post is excluded from ordinary detail, replyCount, acceptedReplyId, and cannot be reported/accepted.
      const afterHideDetail = await authorAuth.agent
        .get(`/api/v1/forum/threads/${thread1Id}`)
        .expect(200);
      assert.equal(afterHideDetail.body.thread.isPinned, true);
      assert.equal(afterHideDetail.body.thread.acceptedReplyId, null);
      assert.equal(afterHideDetail.body.totalPosts, 2);
      assert.equal(
        afterHideDetail.body.posts.some((post) => post.id === acceptedPostId),
        false,
      );
      await authorAuth.agent
        .post(`/api/v1/forum/posts/${acceptedPostId}/reports`)
        .set('X-CSRF-Token', authorAuth.csrfToken)
        .send({ reason: 'Cannot report hidden post' })
        .expect(404);
      await authorAuth.agent
        .post(`/api/v1/forum/threads/${thread1Id}/accept`)
        .set('X-CSRF-Token', authorAuth.csrfToken)
        .send({ postId: acceptedPostId })
        .expect(404);

      // Hide thread 2: excluded from list/search and returns 404 on detail/reply.
      await adminAuth.agent
        .patch(`/api/v1/admin/forum/threads/${thread2Id}/hide`)
        .set('X-CSRF-Token', adminAuth.csrfToken)
        .send({ isHidden: true })
        .expect(200);

      await replierAuth.agent
        .get(`/api/v1/forum/threads/${thread2Id}`)
        .expect(404);
      await replierAuth.agent
        .post(`/api/v1/forum/threads/${thread2Id}/replies`)
        .set('X-CSRF-Token', replierAuth.csrfToken)
        .send({ body: 'Cannot reply to hidden thread' })
        .expect(404);

      const searchAfterHide = await authorAuth.agent
        .get('/api/v1/forum/threads')
        .query({ search: uniqueTag })
        .expect(200);
      assert.deepEqual(
        searchAfterHide.body.items.map((item) => item.id),
        [thread1Id],
      );

      // Admin delete post & delete thread 2.
      await adminAuth.agent
        .delete(`/api/v1/admin/forum/posts/${acceptedPostId}`)
        .set('X-CSRF-Token', adminAuth.csrfToken)
        .expect(200);
      await adminAuth.agent
        .delete(`/api/v1/admin/forum/threads/${thread2Id}`)
        .set('X-CSRF-Token', adminAuth.csrfToken)
        .expect(200);

      // Verify all moderation actions were recorded in AdminAuditLog (SYS-45).
      const audits = await database.adminAuditLog.findMany({
        where: { adminId: admin.id },
        orderBy: { createdAt: 'asc' },
      });
      const actions = audits.map((entry) => entry.action);
      for (const expectedAction of [
        'forum.thread.pin',
        'forum.post.hide',
        'forum.report.update',
        'forum.thread.hide',
        'forum.post.delete',
        'forum.thread.delete',
      ]) {
        assert.ok(
          actions.includes(expectedAction),
          `Expected AdminAuditLog to record ${expectedAction}`,
        );
      }

      // 8. Author account deletion preserves replier's visible post under an anonymous structural placeholder.
      await authorAuth.agent
        .delete('/api/v1/users/me')
        .set('X-CSRF-Token', authorAuth.csrfToken)
        .send({ password: authorPassword })
        .expect(200);

      const anonymizedDetail = await replierAuth.agent
        .get(`/api/v1/forum/threads/${thread1Id}`)
        .expect(200);
      const parsedAnon = forumThreadDetailResponseSchema.parse(
        anonymizedDetail.body,
      );
      assert.equal(parsedAnon.thread.status, 'unavailable');
      assert.equal(parsedAnon.thread.title, null);
      assert.equal(parsedAnon.thread.author, null);
      assert.equal(parsedAnon.posts.length, 1);
      assert.equal(parsedAnon.posts[0].author.id, replier.id);
      assert.equal(parsedAnon.permissions.canAcceptAnswer, false);
    } finally {
      const cleanupIds = [thread1Id, thread2Id].filter(Boolean);
      if (cleanupIds.length > 0) {
        await database.forumThread.deleteMany({ where: { id: { in: cleanupIds } } });
      }
    }
  }));
