/**
 * Unit tests for BE-19 shared forum Zod schemas and text normalization (SYS-39–40, SYS-45).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FORUM_BODY_MAX_LENGTH,
  FORUM_REPORT_REASON_MAX_LENGTH,
  FORUM_TITLE_MAX_LENGTH,
  acceptForumAnswerSchema,
  adminHideForumItemSchema,
  adminPinThreadSchema,
  adminUpdateReportSchema,
  createForumReplySchema,
  createForumReportSchema,
  createForumThreadSchema,
  forumThreadDetailResponseSchema,
  forumThreadListResponseSchema,
  forumThreadListQuerySchema,
} from '@typeflow/shared';
import { normalizeForumText } from '../../src/modules/forum/service.js';

test('forum request schemas enforce bounds, strip NUL bytes, and reject spoofed moderation fields', () => {
  const validThread = createForumThreadSchema.parse({
    title: '  How to improve <script>alert(1)</script> speed?\0 ',
    body: 'Practice slowly first.\0',
  });
  assert.equal(
    validThread.title,
    'How to improve <script>alert(1)</script> speed?',
  );
  assert.equal(validThread.body, 'Practice slowly first.');

  // Reject spoofed moderation/ownership flags on student writes.
  assert.throws(() =>
    createForumThreadSchema.parse({
      title: 'Valid title',
      body: 'Valid body',
      isPinned: true,
    }),
  );
  assert.throws(() =>
    createForumReplySchema.parse({
      body: 'Valid reply',
      isAccepted: true,
    }),
  );

  // Reject empty or over-length payloads.
  assert.throws(() =>
    createForumThreadSchema.parse({ title: '   ', body: 'Valid body' }),
  );
  assert.throws(() =>
    createForumThreadSchema.parse({
      title: 'a'.repeat(FORUM_TITLE_MAX_LENGTH + 1),
      body: 'Valid body',
    }),
  );
  assert.throws(() =>
    createForumReplySchema.parse({
      body: 'b'.repeat(FORUM_BODY_MAX_LENGTH + 1),
    }),
  );
  assert.throws(() =>
    createForumReportSchema.parse({
      reason: 'r'.repeat(FORUM_REPORT_REASON_MAX_LENGTH + 1),
    }),
  );

  // UUID validation for acceptAnswer and admin schemas.
  assert.throws(() => acceptForumAnswerSchema.parse({ postId: 'not-a-uuid' }));
  assert.deepEqual(adminPinThreadSchema.parse({ isPinned: true }), {
    isPinned: true,
  });
  assert.deepEqual(
    adminHideForumItemSchema.parse({ isHidden: true, reason: 'Off-topic' }),
    { isHidden: true, reason: 'Off-topic' },
  );
  assert.deepEqual(adminUpdateReportSchema.parse({ status: 'actioned' }), {
    status: 'actioned',
  });
  assert.throws(() => adminUpdateReportSchema.parse({ status: 'invalid' }));
});

test('forum query and response DTO schemas validate normal and anonymized threads and reject private leaks', () => {
  const defaults = forumThreadListQuerySchema.parse({});
  assert.equal(defaults.page, 1);
  assert.equal(defaults.pageSize, 20);
  assert.equal(defaults.answerStatus, 'all');

  const listPayload = forumThreadListResponseSchema.parse({
    items: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        status: 'unavailable',
        title: null,
        author: null,
        isPinned: false,
        replyCount: 2,
        acceptedReplyId: null,
        createdAt: '2026-12-13T12:00:00.000Z',
      },
    ],
    page: 1,
    pageSize: 20,
    totalItems: 1,
    totalPages: 1,
    permissions: { canCreateThread: true },
  });
  assert.equal(listPayload.items[0].status, 'unavailable');

  // Strict author schema rejects private email fields.
  assert.throws(() =>
    forumThreadDetailResponseSchema.parse({
      thread: {
        id: '11111111-1111-4111-8111-111111111111',
        status: 'visible',
        title: 'Home row tips',
        author: {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'Layla',
          email: 'layla@example.test',
        },
        isPinned: false,
        replyCount: 1,
        acceptedReplyId: null,
        createdAt: '2026-12-13T12:00:00.000Z',
      },
      posts: [],
      page: 1,
      pageSize: 20,
      totalPosts: 0,
      totalPages: 0,
      permissions: {
        canReply: true,
        canAcceptAnswer: true,
        canReport: true,
      },
    }),
  );

  assert.equal(normalizeForumText('  hi\0 there  '), 'hi there');
});
