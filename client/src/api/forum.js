/**
 * Forum HTTP transport adapter wired to the real `/api/v1/forum/*` endpoints (BE-19).
 * Validates all queries and payloads against `@typeflow/shared` schemas and projects
 * backend DTOs into the presentation shape expected by `ForumView` and `ForumThread`.
 */
import {
  acceptForumAnswerSchema,
  createForumReplySchema,
  createForumReportSchema,
  createForumThreadSchema,
  forumThreadDetailQuerySchema,
  forumThreadListQuerySchema,
} from '@typeflow/shared';
import { request } from './client.js';

/** Convert a safe server author object into a display string for forum cards. */
function formatAuthorName(author) {
  if (!author) {
    return 'Deleted member';
  }
  if (typeof author === 'string') {
    return author;
  }
  return author.name?.trim() || 'Member';
}

/**
 * Create an account-scoped forum API adapter backed by `/api/v1/forum`.
 *
 * @param {{ id?: string, role?: string, name?: string }} user Authenticated user summary.
 * @param {{ csrfToken?: string|null }} [options={}] Current session CSRF token for writes.
 * @returns {object} Forum read and write operations.
 */
export function createForumApi(user, { csrfToken = null } = {}) {
  void user;

  /** List paginated visible discussions with optional search and answer-status filters. */
  async function list({
    page = 1,
    pageSize = 20,
    search = '',
    answerStatus = 'all',
    signal,
  } = {}) {
    const query = { page, pageSize, answerStatus };
    if (typeof search === 'string' && search.trim()) {
      query.search = search.trim();
    }

    const data = await request('/forum/threads', {
      query,
      querySchema: forumThreadListQuerySchema,
      signal,
    });

    return {
      items: (data.items || []).map((item) => ({
        id: item.id,
        status: item.status,
        title: item.title,
        author: formatAuthorName(item.author),
        category: 'general',
        isPinned: Boolean(item.isPinned),
        // The server stores the opening post in `posts`; display reply count excluding it.
        replyCount: Math.max(0, (item.replyCount ?? 0) - 1),
        acceptedReplyId: item.acceptedReplyId ?? null,
        createdAt: item.createdAt,
      })),
      page: data.page ?? page,
      pageSize: data.pageSize ?? pageSize,
      totalItems: data.totalItems ?? 0,
      totalPages: Math.max(1, data.totalPages ?? 1),
      permissions: data.permissions ?? { canCreateThread: false },
    };
  }

  /** Fetch one visible thread and its paginated visible posts. */
  async function detail({ threadId, page = 1, pageSize = 20, signal } = {}) {
    const data = await request(
      `/forum/threads/${encodeURIComponent(threadId)}`,
      {
        query: { page, pageSize },
        querySchema: forumThreadDetailQuerySchema,
        signal,
      },
    );

    const posts = Array.isArray(data.posts) ? data.posts : [];
    const openingPost = page === 1 && posts.length > 0 ? posts[0] : null;
    const replyPosts = page === 1 ? posts.slice(1) : posts;

    return {
      id: data.thread.id,
      openingPostId: openingPost?.id ?? null,
      status: data.thread.status,
      title: data.thread.title,
      author: formatAuthorName(data.thread.author),
      body: openingPost?.content ?? '',
      acceptedReplyId: data.thread.acceptedReplyId ?? null,
      replyCount: Math.max(0, (data.totalPosts ?? posts.length) - 1),
      replies: replyPosts.map((post) => ({
        id: post.id,
        status: post.status,
        author: formatAuthorName(post.author),
        body: post.content,
        isAccepted: Boolean(post.isAccepted),
        createdAt: post.createdAt,
        permissions: post.permissions ?? { canReport: false },
      })),
      page: data.page ?? page,
      totalPages: Math.max(1, data.totalPages ?? 1),
      permissions: {
        canReply: Boolean(data.permissions?.canReply),
        canAcceptAnswer: Boolean(data.permissions?.canAcceptAnswer),
        canReport: Boolean(data.permissions?.canReport && openingPost?.id),
      },
    };
  }

  /** Create a new forum thread with its opening post. */
  async function create({ title, body } = {}) {
    const data = await request('/forum/threads', {
      method: 'POST',
      csrfToken,
      authenticated: true,
      requestSchema: createForumThreadSchema,
      body: { title, body },
    });
    return { threadId: data.threadId, page: 1 };
  }

  /** Append a reply post to an existing visible thread. */
  async function reply({ threadId, body } = {}) {
    const data = await request(
      `/forum/threads/${encodeURIComponent(threadId)}/replies`,
      {
        method: 'POST',
        csrfToken,
        authenticated: true,
        requestSchema: createForumReplySchema,
        body: { body },
      },
    );
    return { threadId: data.threadId, page: 1 };
  }

  /** Mark one visible reply as the sole accepted answer on an owned thread. */
  async function accept({ threadId, replyId } = {}) {
    return request(
      `/forum/threads/${encodeURIComponent(threadId)}/accept`,
      {
        method: 'POST',
        csrfToken,
        authenticated: true,
        requestSchema: acceptForumAnswerSchema,
        body: { postId: replyId },
      },
    );
  }

  /** Submit a moderation report for a visible forum post. */
  async function report({ postId, reason } = {}) {
    return request(
      `/forum/posts/${encodeURIComponent(postId)}/reports`,
      {
        method: 'POST',
        csrfToken,
        authenticated: true,
        requestSchema: createForumReportSchema,
        body: { reason },
      },
    );
  }

  return {
    source: 'api',
    list,
    detail,
    create,
    reply,
    accept,
    report,
  };
}
