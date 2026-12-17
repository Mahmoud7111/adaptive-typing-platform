import { Router } from 'express';
import { authRoutes } from './modules/auth/routes.js';
import { userRoutes } from './modules/users/routes.js';
import { sessionRoutes } from './modules/sessions/routes.js';
import { createAuthMiddleware, requireRole } from './middleware/auth.js';
import { createPathService } from './modules/path/service.js';
import { getGamificationSummary } from './modules/gamification/service.js';
import { courseRoutes } from './modules/courses/routes.js';
import { adminCourseRoutes } from './modules/courses/adminRoutes.js';
import { adminRoutes } from './modules/admin/routes.js';
import { internalRoutes } from './modules/internal/routes.js';
import { createCourseService } from './modules/courses/service.js';
import { idSchema, progressResponseSchema } from '@typeflow/shared';
import { parse } from './middleware/validate.js';

export function createRoutes(deps) {
  const router = Router();
  const authenticate = createAuthMiddleware(deps);
  const courses = createCourseService(deps);
  // Register /users/me/enrollments before /users so userRoutes' CSRF middleware does not intercept GET reads.
  router.get('/users/me/enrollments', authenticate, requireRole('STUDENT'), async (req, res) => {
    res.json(await courses.myEnrollments(req.user.id));
  });
  router.use('/auth', authRoutes(deps));
  // Cron endpoint authenticates with CRON_SECRET bearer token, not user cookies.
  router.use('/internal', internalRoutes(deps));
  router.use('/users', userRoutes(deps));
  router.use('/sessions', sessionRoutes(deps));
  router.use('/courses', courseRoutes(deps));
  router.get('/enrollments/:id/path', authenticate, requireRole('STUDENT'), async (req, res) => {
    res.json(await courses.ownedPath(req.user.id, parse(idSchema, req.params.id)));
  });
  const path = createPathService(deps);
  // Unified progress combines the shared key/session snapshot with owned enrollment summaries.
  router.get('/progress', authenticate, requireRole('STUDENT'), async (req, res) => {
    const [pathData, { enrollments }] = await Promise.all([
      path(req.user),
      courses.myEnrollments(req.user.id),
    ]);
    res.json(progressResponseSchema.parse({
      sessions: pathData.sessions,
      keys: pathData.keys,
      enrollments,
    }));
  });
  for (const endpoint of ['/path', '/path/keyboard', '/dashboard', '/gamification']) {
    router.get(endpoint, authenticate, requireRole('STUDENT'), async (req, res) => {
      if (endpoint === '/gamification') {
        return res.json(await getGamificationSummary(deps.database, req.user.id, deps.now?.()));
      }
      const data = await path(req.user);
      if (endpoint === '/path' || endpoint === '/path/keyboard') return res.json({ groups: data.groups, keys: data.keys, recommendation: data.recommendation });
      res.json({ user: data.user, streak: data.streak, dailyGoal: data.dailyGoal, recommendation: data.recommendation, recentSessions: data.recentSessions });
    });
  }
  router.use('/admin/courses', adminCourseRoutes(deps));
  router.use('/admin', adminRoutes(deps));
  return router;
}
