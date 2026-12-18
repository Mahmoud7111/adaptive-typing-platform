/**
 * Protected Admin routes for course draft authoring, graph validation,
 * non-persistent path preview, immutable publication, successor branching,
 * and archival (BE-12, SYS-58, SYS-62, SYS-63).
 */
import { Router } from 'express';
import {
  adminCourseListQuerySchema,
  createAdminCourseRequestSchema,
  updateAdminCourseRequestSchema,
  publishCourseRequestSchema,
  previewCourseRequestSchema,
} from '@typeflow/shared';
import { csrf, createAuthMiddleware, requireRole } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { createCoursePublicationService } from './publication.js';

/** Mount Admin-only course authoring and publication routes under /admin/courses. */
export function adminCourseRoutes(deps) {
  const router = Router();
  const service = createCoursePublicationService(deps);
  const authenticate = createAuthMiddleware(deps);
  const protectWrite = [authenticate, requireRole('ADMIN'), csrf(deps.config)];

  router.get('/', authenticate, requireRole('ADMIN'), async (req, res) => {
    const filters = parse(adminCourseListQuerySchema, req.query);
    res.json(await service.list(filters));
  });

  router.get('/:courseId', authenticate, requireRole('ADMIN'), async (req, res) => {
    res.json(await service.detail(req.params.courseId));
  });

  router.post('/', ...protectWrite, async (req, res) => {
    const body = parse(createAdminCourseRequestSchema, req.body);
    const created = await service.createDraft(req.user, body);
    res.status(201).json(created);
  });

  router.put('/:courseId', ...protectWrite, async (req, res) => {
    const body = parse(updateAdminCourseRequestSchema, req.body);
    const updated = await service.updateDraft(req.user, req.params.courseId, body);
    res.json(updated);
  });

  router.post('/:courseId/validate', ...protectWrite, async (req, res) => {
    const override =
      req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0
        ? req.body
        : null;
    res.json(await service.validate(req.params.courseId, override));
  });

  router.post('/:courseId/preview', ...protectWrite, async (req, res) => {
    const body = parse(previewCourseRequestSchema, req.body ?? {});
    res.json(await service.preview(req.params.courseId, body));
  });

  router.post('/:courseId/publish', ...protectWrite, async (req, res) => {
    const body = parse(publishCourseRequestSchema, req.body ?? {});
    res.json(await service.publish(req.user, req.params.courseId, body));
  });

  router.post('/:courseId/successor', ...protectWrite, async (req, res) => {
    const created = await service.createSuccessorDraft(req.user, req.params.courseId);
    res.status(201).json(created);
  });

  router.post('/:courseId/archive', ...protectWrite, async (req, res) => {
    res.json(await service.archive(req.user, req.params.courseId));
  });

  router.delete('/:courseId', ...protectWrite, async (req, res) => {
    res.json(await service.remove(req.user, req.params.courseId));
  });

  return router;
}
