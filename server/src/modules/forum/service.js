/**
 * Forum discussion and admin moderation service (BE-19, SYS-39–40, SYS-45).
 *
 * Core invariants:
 * - Public reading remains fail-closed until approved; authenticated Student/Admin
 *   callers read visible discussions, while Student-only actions enforce role, CSRF,
 *   and thread ownership on accepted-answer updates.
 * - Hidden threads and hidden posts are excluded from every ordinary list, search,
 *   detail, reply, accept, and report operation (returning 404 on direct lookup).
 * - Accepting an answer locks the parent `ForumThread` row (`FOR UPDATE`) inside a
 *   Serializable transaction so concurrent accept calls deterministically obey the
 *   PostgreSQL partial unique index `ForumPost_one_accepted_per_thread`.
 * - Anonymized structural threads (`userId: null, title: null`) created by account
 *   deletion stay navigable for remaining contributors' replies without exposing the
 *   deleted author's identity or allowing new accept-answer mutations.
 * - All admin moderation mutations (pin, hide, delete, report status update) require
 *   `ADMIN` role and record minimal, secret-free `AdminAuditLog` entries atomically.
 */

import { HttpError } from '../../middleware/validate.js';
import { transaction } from '../../db/transaction.js';
import { recordAdminAudit } from '../admin/audit.js';

/**
 * Normalizes plain-text forum content by stripping NUL bytes and trimming outer whitespace.
 * Forum text is always stored and returned as inert plain JSON text (never rendered as HTML).
 *
 * @param {string} value Raw user-supplied text.
 * @returns {string} Cleaned plain text.
 */
export function normalizeForumText(value) {
  return String(value ?? '')
    .replaceAll('\0', '')
    .trim();
}

/**
 * Projects a user relation into the allowlisted public forum author DTO.
 * Never exposes email, passwordHash, tokens, or private learning metrics.
 *
 * @param {{ id: string, name?: string|null }|null|undefined} user Author record.
 * @returns {{ id: string, name: string|null }|null}
 */
function toSafeAuthor(user) {
  if (!user || !user.id) {
    return null;
  }
  return {
    id: user.id,
    name: user.name ?? null,
  };
}

/**
 * Projects a visible `ForumPost` row into the safe public DTO.
 *
 * @param {object} post Prisma ForumPost row with `user` relation.
 * @param {object} actor Authenticated actor (`role`, `id`).
 * @returns {object}
 */
function toSafePost(post, actor) {
  return {
    id: post.id,
    threadId: post.threadId,
    status: 'visible',
    author: toSafeAuthor(post.user) ?? { id: post.userId, name: null },
    content: post.content,
    isAccepted: Boolean(post.isAccepted),
    createdAt:
      post.createdAt instanceof Date
        ? post.createdAt.toISOString()
        : String(post.createdAt),
    permissions: {
      canReport: actor?.role === 'STUDENT',
    },
  };
}

/**
 * Projects a visible `ForumThread` row into the safe summary DTO.
 * Threads anonymized by author account deletion (`userId === null && title === null`)
 * expose `status: 'unavailable'` with `title: null` and `author: null` while retaining
 * visible reply counts for remaining contributors.
 *
 * @param {object} thread Prisma ForumThread row with visible `posts` and `user`.
 * @returns {object}
 */
function toSafeThreadSummary(thread) {
  const isAnonymousPlaceholder = thread.userId === null && thread.title === null;
  const visiblePosts = Array.isArray(thread.posts) ? thread.posts : [];
  const acceptedPost = visiblePosts.find((post) => post.isAccepted && !post.isHidden);

  return {
    id: thread.id,
    status: isAnonymousPlaceholder ? 'unavailable' : 'visible',
    title: isAnonymousPlaceholder ? null : thread.title,
    author: isAnonymousPlaceholder ? null : toSafeAuthor(thread.user),
    isPinned: Boolean(thread.isPinned),
    replyCount: visiblePosts.length,
    acceptedReplyId: acceptedPost?.id ?? null,
    createdAt:
      thread.createdAt instanceof Date
        ? thread.createdAt.toISOString()
        : String(thread.createdAt),
  };
}

/**
 * Asserts the caller is an authenticated Student.
 *
 * @param {object} actor Authenticated user.
 */
function assertStudent(actor) {
  if (!actor || actor.role !== 'STUDENT') {
    throw new HttpError(403, 'FORBIDDEN', 'Student access required');
  }
}

/**
 * Asserts the caller is an authenticated Admin.
 *
 * @param {object} actor Authenticated user.
 */
function assertAdmin(actor) {
  if (!actor || actor.role !== 'ADMIN') {
    throw new HttpError(403, 'FORBIDDEN', 'Administrator access required');
  }
}

/**
 * Creates the forum and moderation service bound to injected database and clock dependencies.
 *
 * @param {{ database: object, now?: () => Date }} deps Service dependencies.
 * @returns {object} Forum and moderation service operations.
 */
export function createForumService({ database, now = () => new Date() }) {
  return {
    /**
     * Lists visible (non-hidden) forum threads with pagination, search, and answer-status filters.
     * Hidden threads and hidden posts never appear in list results, counts, or search matches.
     *
     * @param {object} actor Authenticated Student or Admin.
     * @param {{ page: number, pageSize: number, search?: string, answerStatus?: string }} query
     * @returns {Promise<object>} Paginated thread list DTO.
     */
    async listThreads(actor, { page = 1, pageSize = 20, search = '', answerStatus = 'all' } = {}) {
      const normalizedSearch = normalizeForumText(search);
      const where = {
        isHidden: false,
        ...(normalizedSearch
          ? {
              OR: [
                { title: { contains: normalizedSearch, mode: 'insensitive' } },
                {
                  posts: {
                    some: {
                      isHidden: false,
                      content: { contains: normalizedSearch, mode: 'insensitive' },
                    },
                  },
                },
              ],
            }
          : {}),
        ...(answerStatus === 'accepted'
          ? { posts: { some: { isHidden: false, isAccepted: true } } }
          : answerStatus === 'unaccepted'
            ? { posts: { none: { isHidden: false, isAccepted: true } } }
            : {}),
      };

      const skip = (page - 1) * pageSize;
      const [totalItems, threads] = await Promise.all([
        database.forumThread.count({ where }),
        database.forumThread.findMany({
          where,
          orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: pageSize,
          include: {
            user: { select: { id: true, name: true } },
            posts: {
              where: { isHidden: false },
              select: { id: true, isAccepted: true, isHidden: true },
            },
          },
        }),
      ]);

      return {
        items: threads.map((thread) => toSafeThreadSummary(thread)),
        page,
        pageSize,
        totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize),
        permissions: {
          canCreateThread: actor?.role === 'STUDENT',
        },
      };
    },

    /**
     * Returns one visible thread with its paginated visible posts.
     * Hidden or missing threads return `404 NOT_FOUND`.
     *
     * @param {object} actor Authenticated Student or Admin.
     * @param {string} threadId Thread UUID.
     * @param {{ page?: number, pageSize?: number }} [query={}]
     * @returns {Promise<object>} Thread detail DTO.
     */
    async getThread(actor, threadId, { page = 1, pageSize = 20 } = {}) {
      const thread = await database.forumThread.findFirst({
        where: { id: threadId, isHidden: false },
        include: {
          user: { select: { id: true, name: true } },
          posts: {
            where: { isHidden: false },
            select: { id: true, isAccepted: true, isHidden: true },
          },
        },
      });

      if (!thread) {
        throw new HttpError(404, 'NOT_FOUND', 'Forum thread not found');
      }

      const skip = (page - 1) * pageSize;
      const [totalPosts, pagePosts] = await Promise.all([
        database.forumPost.count({ where: { threadId, isHidden: false } }),
        database.forumPost.findMany({
          where: { threadId, isHidden: false },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          skip,
          take: pageSize,
          include: {
            user: { select: { id: true, name: true } },
          },
        }),
      ]);

      const isOwner = actor?.role === 'STUDENT' && thread.userId !== null && thread.userId === actor.id;

      return {
        thread: toSafeThreadSummary(thread),
        posts: pagePosts.map((post) => toSafePost(post, actor)),
        page,
        pageSize,
        totalPosts,
        totalPages: totalPosts === 0 ? 0 : Math.ceil(totalPosts / pageSize),
        permissions: {
          canReply: actor?.role === 'STUDENT',
          canAcceptAnswer: isOwner,
          canReport: actor?.role === 'STUDENT',
        },
      };
    },

    /**
     * Creates a new forum thread and its initial opening post atomically.
     *
     * @param {object} actor Authenticated Student.
     * @param {{ title: string, body: string }} input Validated thread payload.
     * @returns {Promise<object>} Created thread and initial post DTOs.
     */
    async createThread(actor, { title, body }) {
      assertStudent(actor);
      const cleanTitle = normalizeForumText(title);
      const cleanBody = normalizeForumText(body);
      const instant = now();

      return transaction(database, async (tx) => {
        const thread = await tx.forumThread.create({
          data: {
            userId: actor.id,
            title: cleanTitle,
            isPinned: false,
            isHidden: false,
            createdAt: instant,
          },
          include: {
            user: { select: { id: true, name: true } },
          },
        });

        const openingPost = await tx.forumPost.create({
          data: {
            threadId: thread.id,
            userId: actor.id,
            content: cleanBody,
            isHidden: false,
            isAccepted: false,
            createdAt: instant,
          },
          include: {
            user: { select: { id: true, name: true } },
          },
        });

        return {
          threadId: thread.id,
          postId: openingPost.id,
          thread: toSafeThreadSummary({ ...thread, posts: [openingPost] }),
          post: toSafePost(openingPost, actor),
        };
      });
    },

    /**
     * Appends a visible reply post to an existing visible thread.
     * Rejects hidden or missing threads with `404 NOT_FOUND`.
     *
     * @param {object} actor Authenticated Student.
     * @param {string} threadId Target thread UUID.
     * @param {{ body: string }} input Validated reply body.
     * @returns {Promise<object>} Created reply DTO.
     */
    async createReply(actor, threadId, { body }) {
      assertStudent(actor);
      const cleanBody = normalizeForumText(body);
      const instant = now();

      return transaction(database, async (tx) => {
        const thread = await tx.forumThread.findFirst({
          where: { id: threadId, isHidden: false },
          select: { id: true },
        });
        if (!thread) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum thread not found');
        }

        const post = await tx.forumPost.create({
          data: {
            threadId: thread.id,
            userId: actor.id,
            content: cleanBody,
            isHidden: false,
            isAccepted: false,
            createdAt: instant,
          },
          include: {
            user: { select: { id: true, name: true } },
          },
        });

        return {
          threadId: thread.id,
          post: toSafePost(post, actor),
        };
      });
    },

    /**
     * Marks one visible post as the sole accepted answer on an owned thread (SYS-39).
     *
     * Concurrency & integrity guarantees:
     * - Locks the parent `ForumThread` row (`FOR UPDATE`) inside a Serializable transaction
     *   so concurrent accept calls serialize cleanly and obey `ForumPost_one_accepted_per_thread`.
     * - Enforces thread ownership (`thread.userId === actor.id`); non-owners and anonymized
     *   threads fail with `403 FORBIDDEN`.
     * - Validates the target post exists, is not hidden, and belongs to `threadId`.
     *
     * @param {object} actor Authenticated Student thread owner.
     * @param {string} threadId Thread UUID.
     * @param {{ postId: string }} input Target post UUID.
     * @returns {Promise<{ threadId: string, acceptedReplyId: string }>}
     */
    async acceptAnswer(actor, threadId, { postId }) {
      assertStudent(actor);

      return transaction(database, async (tx) => {
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`SELECT id FROM "ForumThread" WHERE id = ${threadId}::uuid FOR UPDATE`;
        }

        const thread = await tx.forumThread.findFirst({
          where: { id: threadId, isHidden: false },
          select: { id: true, userId: true },
        });
        if (!thread) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum thread not found');
        }

        if (thread.userId === null || thread.userId !== actor.id) {
          throw new HttpError(
            403,
            'FORBIDDEN',
            'Only the thread owner can accept an answer',
          );
        }

        const post = await tx.forumPost.findUnique({
          where: { id: postId },
          select: { id: true, threadId: true, isHidden: true },
        });
        if (!post || post.isHidden) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum post not found');
        }
        if (post.threadId !== threadId) {
          throw new HttpError(
            400,
            'INVALID_REQUEST',
            'Post does not belong to this thread',
          );
        }

        // Clear any previously accepted post on this thread before marking the new one.
        await tx.forumPost.updateMany({
          where: { threadId, isAccepted: true, NOT: { id: postId } },
          data: { isAccepted: false },
        });

        await tx.forumPost.update({
          where: { id: postId },
          data: { isAccepted: true },
        });

        return {
          threadId,
          acceptedReplyId: postId,
        };
      });
    },

    /**
     * Submits a report against a visible post on a visible thread (SYS-39).
     * Does not hide content in ordinary views; reports enter the admin moderation queue.
     *
     * @param {object} actor Authenticated Student.
     * @param {string} postId Target post UUID.
     * @param {{ reason: string }} input Validated report reason.
     * @returns {Promise<{ reportId: string, postId: string, status: string }>}
     */
    async reportPost(actor, postId, { reason }) {
      assertStudent(actor);
      const cleanReason = normalizeForumText(reason);
      const instant = now();

      return transaction(database, async (tx) => {
        const post = await tx.forumPost.findFirst({
          where: {
            id: postId,
            isHidden: false,
            thread: { isHidden: false },
          },
          select: { id: true, threadId: true },
        });
        if (!post) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum post not found');
        }

        const report = await tx.forumReport.create({
          data: {
            postId: post.id,
            reporterId: actor.id,
            reason: cleanReason,
            status: 'open',
            createdAt: instant,
          },
        });

        return {
          reportId: report.id,
          postId: post.id,
          threadId: post.threadId,
          status: report.status,
        };
      });
    },

    // -------------------------------------------------------------------------
    // Admin moderation workflows (SYS-40, SYS-45)
    // -------------------------------------------------------------------------

    /**
     * Lists paginated forum reports for Admin moderation review.
     * Exposes only safe moderation metadata (no emails, password hashes, or keystroke logs).
     *
     * @param {object} actor Authenticated Admin.
     * @param {{ page?: number, pageSize?: number, status?: string }} [query={}]
     * @returns {Promise<object>}
     */
    async listReportsForAdmin(actor, { page = 1, pageSize = 20, status = 'open' } = {}) {
      assertAdmin(actor);

      const where = status === 'all' ? {} : { status };
      const skip = (page - 1) * pageSize;

      const [totalItems, reports] = await Promise.all([
        database.forumReport.count({ where }),
        database.forumReport.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: pageSize,
          include: {
            reporter: { select: { id: true, name: true } },
            post: {
              select: {
                id: true,
                threadId: true,
                content: true,
                isHidden: true,
                isAccepted: true,
                user: { select: { id: true, name: true } },
                thread: {
                  select: {
                    id: true,
                    title: true,
                    isPinned: true,
                    isHidden: true,
                  },
                },
              },
            },
          },
        }),
      ]);

      return {
        items: reports.map((report) => ({
          id: report.id,
          postId: report.postId,
          threadId: report.post.threadId,
          reason: report.reason,
          status: report.status,
          createdAt: report.createdAt.toISOString(),
          reporter: toSafeAuthor(report.reporter),
          post: {
            id: report.post.id,
            content: report.post.content,
            isHidden: report.post.isHidden,
            isAccepted: report.post.isAccepted,
            author: toSafeAuthor(report.post.user),
          },
          thread: {
            id: report.post.thread.id,
            title: report.post.thread.title,
            isPinned: report.post.thread.isPinned,
            isHidden: report.post.thread.isHidden,
          },
        })),
        page,
        pageSize,
        totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize),
      };
    },

    /**
     * Pins or unpins a forum thread and records an `AdminAuditLog` entry atomically.
     *
     * @param {object} actor Authenticated Admin.
     * @param {string} threadId Thread UUID.
     * @param {{ isPinned: boolean }} input Pin toggle.
     * @returns {Promise<{ id: string, isPinned: boolean }>}
     */
    async pinThread(actor, threadId, { isPinned }) {
      assertAdmin(actor);
      const instant = now();

      return transaction(database, async (tx) => {
        const existing = await tx.forumThread.findUnique({
          where: { id: threadId },
          select: { id: true, isPinned: true },
        });
        if (!existing) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum thread not found');
        }

        const updated = await tx.forumThread.update({
          where: { id: threadId },
          data: { isPinned },
          select: { id: true, isPinned: true },
        });

        await recordAdminAudit(tx, {
          adminId: actor.id,
          action: 'forum.thread.pin',
          targetType: 'ForumThread',
          targetId: threadId,
          details: { previousIsPinned: existing.isPinned, isPinned },
          createdAt: instant,
        });

        return updated;
      });
    },

    /**
     * Hides or unhides a forum thread and records an `AdminAuditLog` entry atomically.
     *
     * @param {object} actor Authenticated Admin.
     * @param {string} threadId Thread UUID.
     * @param {{ isHidden: boolean, reason?: string }} input Hide toggle and optional summary.
     * @returns {Promise<{ id: string, isHidden: boolean }>}
     */
    async hideThread(actor, threadId, { isHidden, reason = '' }) {
      assertAdmin(actor);
      const instant = now();

      return transaction(database, async (tx) => {
        const existing = await tx.forumThread.findUnique({
          where: { id: threadId },
          select: { id: true, isHidden: true },
        });
        if (!existing) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum thread not found');
        }

        const updated = await tx.forumThread.update({
          where: { id: threadId },
          data: { isHidden },
          select: { id: true, isHidden: true },
        });

        await recordAdminAudit(tx, {
          adminId: actor.id,
          action: 'forum.thread.hide',
          targetType: 'ForumThread',
          targetId: threadId,
          details: {
            previousIsHidden: existing.isHidden,
            isHidden,
            ...(reason ? { reason } : {}),
          },
          createdAt: instant,
        });

        return updated;
      });
    },

    /**
     * Deletes a forum thread (cascading posts and reports) and audits the action atomically.
     *
     * @param {object} actor Authenticated Admin.
     * @param {string} threadId Thread UUID.
     * @returns {Promise<{ id: string, deleted: true }>}
     */
    async deleteThread(actor, threadId) {
      assertAdmin(actor);
      const instant = now();

      return transaction(database, async (tx) => {
        const existing = await tx.forumThread.findUnique({
          where: { id: threadId },
          select: { id: true, userId: true },
        });
        if (!existing) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum thread not found');
        }

        await tx.forumThread.delete({ where: { id: threadId } });

        await recordAdminAudit(tx, {
          adminId: actor.id,
          action: 'forum.thread.delete',
          targetType: 'ForumThread',
          targetId: threadId,
          details: { hadAuthor: Boolean(existing.userId) },
          createdAt: instant,
        });

        return { id: threadId, deleted: true };
      });
    },

    /**
     * Hides or unhides a forum post and records an `AdminAuditLog` entry atomically.
     * Hiding an accepted post also clears `isAccepted` so hidden content is never exposed
     * as an accepted answer.
     *
     * @param {object} actor Authenticated Admin.
     * @param {string} postId Post UUID.
     * @param {{ isHidden: boolean, reason?: string }} input Hide toggle and optional summary.
     * @returns {Promise<{ id: string, threadId: string, isHidden: boolean, isAccepted: boolean }>}
     */
    async hidePost(actor, postId, { isHidden, reason = '' }) {
      assertAdmin(actor);
      const instant = now();

      return transaction(database, async (tx) => {
        const existing = await tx.forumPost.findUnique({
          where: { id: postId },
          select: { id: true, threadId: true, isHidden: true, isAccepted: true },
        });
        if (!existing) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum post not found');
        }

        const updated = await tx.forumPost.update({
          where: { id: postId },
          data: {
            isHidden,
            ...(isHidden ? { isAccepted: false } : {}),
          },
          select: { id: true, threadId: true, isHidden: true, isAccepted: true },
        });

        await recordAdminAudit(tx, {
          adminId: actor.id,
          action: 'forum.post.hide',
          targetType: 'ForumPost',
          targetId: postId,
          details: {
            threadId: existing.threadId,
            previousIsHidden: existing.isHidden,
            isHidden,
            clearedAccepted: Boolean(isHidden && existing.isAccepted),
            ...(reason ? { reason } : {}),
          },
          createdAt: instant,
        });

        return updated;
      });
    },

    /**
     * Deletes a forum post (cascading its reports) and audits the action atomically.
     *
     * @param {object} actor Authenticated Admin.
     * @param {string} postId Post UUID.
     * @returns {Promise<{ id: string, threadId: string, deleted: true }>}
     */
    async deletePost(actor, postId) {
      assertAdmin(actor);
      const instant = now();

      return transaction(database, async (tx) => {
        const existing = await tx.forumPost.findUnique({
          where: { id: postId },
          select: { id: true, threadId: true, isAccepted: true },
        });
        if (!existing) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum post not found');
        }

        await tx.forumPost.delete({ where: { id: postId } });

        await recordAdminAudit(tx, {
          adminId: actor.id,
          action: 'forum.post.delete',
          targetType: 'ForumPost',
          targetId: postId,
          details: {
            threadId: existing.threadId,
            wasAccepted: existing.isAccepted,
          },
          createdAt: instant,
        });

        return { id: postId, threadId: existing.threadId, deleted: true };
      });
    },

    /**
     * Updates a forum report's moderation status and records an `AdminAuditLog` entry atomically.
     *
     * @param {object} actor Authenticated Admin.
     * @param {string} reportId Report UUID.
     * @param {{ status: string }} input New report status.
     * @returns {Promise<{ id: string, postId: string, status: string }>}
     */
    async updateReportStatus(actor, reportId, { status }) {
      assertAdmin(actor);
      const instant = now();

      return transaction(database, async (tx) => {
        const existing = await tx.forumReport.findUnique({
          where: { id: reportId },
          select: { id: true, postId: true, status: true },
        });
        if (!existing) {
          throw new HttpError(404, 'NOT_FOUND', 'Forum report not found');
        }

        const updated = await tx.forumReport.update({
          where: { id: reportId },
          data: { status },
          select: { id: true, postId: true, status: true },
        });

        await recordAdminAudit(tx, {
          adminId: actor.id,
          action: 'forum.report.update',
          targetType: 'ForumReport',
          targetId: reportId,
          details: {
            postId: existing.postId,
            previousStatus: existing.status,
            status,
          },
          createdAt: instant,
        });

        return updated;
      });
    },
  };
}
