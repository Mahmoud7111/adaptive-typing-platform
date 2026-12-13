/**
 * Shared runtime Zod schemas for forum discussions, replies, accepted answers,
 * post reports, and admin moderation workflows (BE-19, SYS-39–40, SYS-45).
 *
 * Security invariants:
 * - Bounded string lengths prevent oversized payloads.
 * - Author DTOs expose only safe public identity fields (never email or private stats).
 * - Strict request schemas reject unexpected/spoofed fields (e.g. `isPinned`, `isHidden`, `isAccepted`).
 */

import { z } from 'zod';
import { idSchema } from './session.js';

/** Maximum allowed length for a forum thread title. */
export const FORUM_TITLE_MAX_LENGTH = 180;

/** Maximum allowed length for a forum discussion or reply body. */
export const FORUM_BODY_MAX_LENGTH = 5000;

/** Maximum allowed length for a post report reason. */
export const FORUM_REPORT_REASON_MAX_LENGTH = 1000;

/** Maximum page size permitted for paginated forum listings. */
export const FORUM_MAX_PAGE_SIZE = 50;

/** Valid moderation statuses for a ForumReport record. */
export const forumReportStatusSchema = z.enum([
  'open',
  'reviewed',
  'dismissed',
  'actioned',
]);

/** Safe plain-text string helper stripping NUL bytes and enforcing non-empty trimmed bounds. */
function boundedPlainText(maxLength) {
  return z
    .string()
    .transform((value) => value.replaceAll('\0', '').trim())
    .pipe(z.string().min(1).max(maxLength));
}

/** Query filters for paginated thread listing (`GET /api/v1/forum/threads`). */
export const forumThreadListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(FORUM_MAX_PAGE_SIZE).default(20),
    search: z
      .string()
      .max(120)
      .transform((value) => value.replaceAll('\0', '').trim())
      .optional(),
    answerStatus: z.enum(['all', 'accepted', 'unaccepted']).default('all'),
  })
  .strict();

/** Query filters for paginated replies inside a thread (`GET /api/v1/forum/threads/:id`). */
export const forumThreadDetailQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(FORUM_MAX_PAGE_SIZE).default(20),
  })
  .strict();

/** Request body for creating a new forum thread (`POST /api/v1/forum/threads`). */
export const createForumThreadSchema = z
  .object({
    title: boundedPlainText(FORUM_TITLE_MAX_LENGTH),
    body: boundedPlainText(FORUM_BODY_MAX_LENGTH),
  })
  .strict();

/** Request body for posting a reply (`POST /api/v1/forum/threads/:id/replies`). */
export const createForumReplySchema = z
  .object({
    body: boundedPlainText(FORUM_BODY_MAX_LENGTH),
  })
  .strict();

/** Request body for accepting one answer on an owned thread (`POST /api/v1/forum/threads/:id/accept`). */
export const acceptForumAnswerSchema = z
  .object({
    postId: idSchema,
  })
  .strict();

/** Request body for reporting a visible forum post (`POST /api/v1/forum/posts/:id/reports`). */
export const createForumReportSchema = z
  .object({
    reason: boundedPlainText(FORUM_REPORT_REASON_MAX_LENGTH),
  })
  .strict();

/** Admin moderation request body for pinning/unpinning a thread. */
export const adminPinThreadSchema = z
  .object({
    isPinned: z.boolean(),
  })
  .strict();

/** Admin moderation request body for hiding/unhiding a thread or post. */
export const adminHideForumItemSchema = z
  .object({
    isHidden: z.boolean(),
    reason: z
      .string()
      .max(FORUM_REPORT_REASON_MAX_LENGTH)
      .transform((value) => value.replaceAll('\0', '').trim())
      .optional(),
  })
  .strict();

/** Admin moderation request body for updating a report's review status. */
export const adminUpdateReportSchema = z
  .object({
    status: forumReportStatusSchema,
  })
  .strict();

/** Query filters for the admin moderation report queue (`GET /api/v1/admin/forum/reports`). */
export const adminForumReportsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(FORUM_MAX_PAGE_SIZE).default(20),
    status: z.enum(['all', 'open', 'reviewed', 'dismissed', 'actioned']).default('open'),
  })
  .strict();

/** Safe public author projection (never includes email, role secrets, or private metrics). */
export const forumAuthorSchema = z
  .object({
    id: idSchema,
    name: z.string().nullable(),
  })
  .strict();

/** Visible forum post DTO returned inside thread detail responses. */
export const forumPostSchema = z
  .object({
    id: idSchema,
    threadId: idSchema,
    status: z.literal('visible'),
    author: forumAuthorSchema,
    content: z.string(),
    isAccepted: z.boolean(),
    createdAt: z.string(),
    permissions: z
      .object({
        canReport: z.boolean(),
      })
      .strict(),
  })
  .strict();

/** Thread summary DTO returned in paginated forum listings. */
export const forumThreadSummarySchema = z
  .object({
    id: idSchema,
    status: z.enum(['visible', 'unavailable']),
    title: z.string().nullable(),
    author: forumAuthorSchema.nullable(),
    isPinned: z.boolean(),
    replyCount: z.number().int().nonnegative(),
    acceptedReplyId: idSchema.nullable(),
    createdAt: z.string(),
  })
  .strict();

/** Paginated forum thread list response (`GET /api/v1/forum/threads`). */
export const forumThreadListResponseSchema = z
  .object({
    items: z.array(forumThreadSummarySchema),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    totalItems: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
    permissions: z
      .object({
        canCreateThread: z.boolean(),
      })
      .strict(),
  })
  .strict();

/** Thread detail response with paginated visible posts (`GET /api/v1/forum/threads/:id`). */
export const forumThreadDetailResponseSchema = z
  .object({
    thread: forumThreadSummarySchema,
    posts: z.array(forumPostSchema),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    totalPosts: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
    permissions: z
      .object({
        canReply: z.boolean(),
        canAcceptAnswer: z.boolean(),
        canReport: z.boolean(),
      })
      .strict(),
  })
  .strict();
