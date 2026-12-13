import { Router } from 'express';
import { authRoutes } from './modules/auth/routes.js';
import { userRoutes } from './modules/users/routes.js';
import { sessionRoutes } from './modules/sessions/routes.js';
import { createAuthMiddleware, requireRole } from './middleware/auth.js';
import { createPathService } from './modules/path/service.js';
import { getGamificationSummary } from './modules/gamification/service.js';
import { certificateRoutes } from './modules/certificates/routes.js';
import { courseRoutes } from './modules/courses/routes.js';
import { adminCourseRoutes } from './modules/courses/adminRoutes.js';
import { adminForumRoutes, forumRoutes } from './modules/forum/routes.js';
import { adminRoutes } from './modules/admin/routes.js';
import { createCourseService } from './modules/courses/service.js';
import { idSchema } from '@typeflow/shared';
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
  router.use('/users', userRoutes(deps));
  router.use('/sessions', sessionRoutes(deps));
  router.use('/certificates', certificateRoutes(deps));
  router.use('/courses', courseRoutes(deps));
  router.use('/forum', forumRoutes(deps));
  router.get('/enrollments/:id/path', authenticate, requireRole('STUDENT'), async (req, res) => {
    res.json(await courses.ownedPath(req.user.id, parse(idSchema, req.params.id)));
  });
  const path = createPathService(deps);
  for (const endpoint of ['/path', '/path/keyboard', '/dashboard', '/progress', '/gamification']) {
    router.get(endpoint, authenticate, requireRole('STUDENT'), async (req, res) => {
      if (endpoint === '/gamification') {
        return res.json(await getGamificationSummary(deps.database, req.user.id, deps.now?.()));
      }
      const data = await path(req.user);
      if (endpoint === '/progress') return res.json({ sessions: data.sessions, keys: data.keys });
      if (endpoint === '/path' || endpoint === '/path/keyboard') return res.json({ groups: data.groups, keys: data.keys, recommendation: data.recommendation });
      res.json({ user: data.user, streak: data.streak, dailyGoal: data.dailyGoal, recommendation: data.recommendation, recentSessions: data.recentSessions });
    });
  }
  router.use('/admin/courses', adminCourseRoutes(deps));
  router.use('/admin/forum', adminForumRoutes(deps));
  router.use('/admin', adminRoutes(deps));
  return router;
}
