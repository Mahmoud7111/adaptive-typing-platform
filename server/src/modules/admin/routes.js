/**
 * Protected administration routes for user management, validated content bundles,
 * and immutable learning settings (BE-21, SYS-41–43, SYS-45, SYS-48).
 *
 * Security boundaries:
 * - Every route authenticates via HttpOnly session cookie and enforces `ADMIN` role.
 * - Every state-changing route additionally enforces CSRF token verification.
 * - No fake production admin headers are trusted; no private learner keystroke
 *   logs are exposed by any route.
 */

import { Router } from 'express';
import {
  adminAuditLogFiltersSchema,
  adminContentActivationEnvelopeSchema,
  adminUserFiltersSchema,
  analyticsFiltersSchema,
  createAdminRequestSchema,
  idSchema,
} from '@typeflow/shared';
import {
  createAuthMiddleware,
  csrf,
  requireRole,
} from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { createAnalyticsService } from '../analytics/service.js';
import { createAdminService } from './service.js';

/**
 * Mounts protected Admin routes under `/api/v1/admin`.
 * Preserves the existing `GET /api/v1/admin/ping` health/role probe.
 *
 * @param {object} deps Shared server dependencies (`database`, `config`, `sendMail`, `now`).
 * @returns {import('express').Router}
 */
export function adminRoutes(deps) {
  const router = Router();
  const service = createAdminService(deps);
  const analytics = createAnalyticsService(deps);
  const authenticate = createAuthMiddleware(deps);
  const protectRead = [authenticate, requireRole('ADMIN')];
  const protectWrite = [authenticate, requireRole('ADMIN'), csrf(deps.config)];

  // Existing admin role probe preserved verbatim.
  router.get('/ping', ...protectRead, (_req, res) => {
    res.json({ message: 'Welcome, admin' });
  });

  // ---------------------------------------------------------------------------
  // Reporting analytics (BE-22, SYS-44)
  // ---------------------------------------------------------------------------

  router.get('/analytics', ...protectRead, async (req, res) => {
    const filters = parse(analyticsFiltersSchema, req.query);
    res.json(await analytics.getReport(req.user, filters));
  });

  // ---------------------------------------------------------------------------
  // User management
  // ---------------------------------------------------------------------------

  router.get('/users', ...protectRead, async (req, res) => {
    const filters = parse(adminUserFiltersSchema, req.query);
    res.json(await service.listUsers(req.user, filters));
  });

  router.post('/users/admins', ...protectWrite, async (req, res) => {
    const body = parse(createAdminRequestSchema, req.body);
    const created = await service.createAdmin(req.user, body);
    res.status(201).json(created);
  });

  router.post('/users/:id/deactivate', ...protectWrite, async (req, res) => {
    const targetUserId = parse(idSchema, req.params.id);
    res.json(await service.deactivateUser(req.user, targetUserId));
  });

  router.post('/users/:id/revoke-sessions', ...protectWrite, async (req, res) => {
    const targetUserId = parse(idSchema, req.params.id);
    res.json(await service.revokeUserSessions(req.user, targetUserId));
  });

  router.delete('/users/:id', ...protectWrite, async (req, res) => {
    const targetUserId = parse(idSchema, req.params.id);
    res.json(await service.deleteUser(req.user, targetUserId));
  });

  // ---------------------------------------------------------------------------
  // Content validation & activation (reuses importer's validateContentBundle)
  // ---------------------------------------------------------------------------

  router.get('/content', ...protectRead, async (req, res) => {
    res.json(await service.getContent(req.user));
  });

  router.post('/content/validate', ...protectWrite, async (req, res) => {
    const body = parse(adminContentActivationEnvelopeSchema, req.body);
    res.json(await service.validateContent(req.user, body.bundle));
  });

  router.post('/content/activate', ...protectWrite, async (req, res) => {
    const body = parse(adminContentActivationEnvelopeSchema, req.body);
    res.json(await service.activateContent(req.user, body));
  });

  // ---------------------------------------------------------------------------
  // Immutable versioned learning settings
  // ---------------------------------------------------------------------------

  router.get('/settings', ...protectRead, async (req, res) => {
    res.json(await service.getSettings(req.user));
  });

  router.post('/settings/activate', ...protectWrite, async (req, res) => {
    res.json(await service.activateSettings(req.user, req.body));
  });

  // ---------------------------------------------------------------------------
  // Admin Audit Log (live PostgreSQL AdminAuditLog feed)
  // ---------------------------------------------------------------------------

  router.get('/audit-logs', ...protectRead, async (req, res) => {
    const filters = parse(adminAuditLogFiltersSchema, req.query);
    res.json(await service.listAuditLogs(req.user, filters));
  });

  return router;
}
