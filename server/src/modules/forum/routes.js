/**
 * Forum discussion and admin moderation Express routers (BE-19, SYS-39–40, SYS-45).
 *
 * Security boundaries:
 * - Public reading remains fail-closed (`authenticate` required on reads) until a
 *   public-read policy is explicitly approved.
 * - Student write routes enforce `STUDENT` role, CSRF token verification, strict Zod
 *   request validation, and abuse rate limiting.
 * - Admin moderation routes enforce `ADMIN` role, CSRF verification on every mutation,
 *   and atomic `AdminAuditLog` persistence.
 */

import { Router } from 'express';
import {
  acceptForumAnswerSchema,
  adminForumReportsQuerySchema,
  adminHideForumItemSchema,
  adminPinThreadSchema,
  adminUpdateReportSchema,
  createForumReplySchema,
  createForumReportSchema,
  createForumThreadSchema,
  forumThreadDetailQuerySchema,
  forumThreadListQuerySchema,
  idSchema,
} from '@typeflow/shared';
import {
  createAuthMiddleware,
  csrf,
  requireRole,
} from '../../middleware/auth.js';
import { forumWriteLimiter } from '../../middleware/rateLimit.js';
import { parse } from '../../middleware/validate.js';
import { createForumService } from './service.js';

/**
 * Mounts authenticated forum discussion routes under `/api/v1/forum`.
 *
 * @param {object} deps Shared server dependencies (`database`, `config`, `now`).
 * @returns {import('express').Router}
 */
export function forumRoutes(deps) {
  const router = Router();
  const service = createForumService(deps);
  const authenticate = createAuthMiddleware(deps);
  const writeLimit = forumWriteLimiter(deps.config?.forumRateLimit);
  const studentWrite = [
    authenticate,
    requireRole('STUDENT'),
    csrf(deps.config),
    writeLimit,
  ];

  router.get('/threads', authenticate, async (req, res) => {
    const query = parse(forumThreadListQuerySchema, req.query);
    res.json(await service.listThreads(req.user, query));
  });

  router.get('/threads/:id', authenticate, async (req, res) => {
    const threadId = parse(idSchema, req.params.id);
    const query = parse(forumThreadDetailQuerySchema, req.query);
    res.json(await service.getThread(req.user, threadId, query));
  });

  router.post('/threads', ...studentWrite, async (req, res) => {
    const body = parse(createForumThreadSchema, req.body);
    const created = await service.createThread(req.user, body);
    res.status(201).json(created);
  });

  router.post('/threads/:id/replies', ...studentWrite, async (req, res) => {
    const threadId = parse(idSchema, req.params.id);
    const body = parse(createForumReplySchema, req.body);
    const created = await service.createReply(req.user, threadId, body);
    res.status(201).json(created);
  });

  router.post('/threads/:id/accept', ...studentWrite, async (req, res) => {
    const threadId = parse(idSchema, req.params.id);
    const body = parse(acceptForumAnswerSchema, req.body);
    res.json(await service.acceptAnswer(req.user, threadId, body));
  });

  router.post('/posts/:id/reports', ...studentWrite, async (req, res) => {
    const postId = parse(idSchema, req.params.id);
    const body = parse(createForumReportSchema, req.body);
    const created = await service.reportPost(req.user, postId, body);
    res.status(201).json(created);
  });

  return router;
}

/**
 * Mounts protected Admin forum moderation routes under `/api/v1/admin/forum`.
 *
 * @param {object} deps Shared server dependencies (`database`, `config`, `now`).
 * @returns {import('express').Router}
 */
export function adminForumRoutes(deps) {
  const router = Router();
  const service = createForumService(deps);
  const authenticate = createAuthMiddleware(deps);
  const protectRead = [authenticate, requireRole('ADMIN')];
  const protectWrite = [authenticate, requireRole('ADMIN'), csrf(deps.config)];

  router.get('/reports', ...protectRead, async (req, res) => {
    const query = parse(adminForumReportsQuerySchema, req.query);
    res.json(await service.listReportsForAdmin(req.user, query));
  });

  router.patch('/reports/:id', ...protectWrite, async (req, res) => {
    const reportId = parse(idSchema, req.params.id);
    const body = parse(adminUpdateReportSchema, req.body);
    res.json(await service.updateReportStatus(req.user, reportId, body));
  });

  router.patch('/threads/:id/pin', ...protectWrite, async (req, res) => {
    const threadId = parse(idSchema, req.params.id);
    const body = parse(adminPinThreadSchema, req.body);
    res.json(await service.pinThread(req.user, threadId, body));
  });

  router.patch('/threads/:id/hide', ...protectWrite, async (req, res) => {
    const threadId = parse(idSchema, req.params.id);
    const body = parse(adminHideForumItemSchema, req.body);
    res.json(await service.hideThread(req.user, threadId, body));
  });

  router.delete('/threads/:id', ...protectWrite, async (req, res) => {
    const threadId = parse(idSchema, req.params.id);
    res.json(await service.deleteThread(req.user, threadId));
  });

  router.patch('/posts/:id/hide', ...protectWrite, async (req, res) => {
    const postId = parse(idSchema, req.params.id);
    const body = parse(adminHideForumItemSchema, req.body);
    res.json(await service.hidePost(req.user, postId, body));
  });

  router.delete('/posts/:id', ...protectWrite, async (req, res) => {
    const postId = parse(idSchema, req.params.id);
    res.json(await service.deletePost(req.user, postId));
  });

  return router;
}
