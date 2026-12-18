import { Router } from 'express';
import { authRoutes } from './modules/auth/routes.js';
import { userRoutes } from './modules/users/routes.js';
import { sessionRoutes } from './modules/sessions/routes.js';
import { createAuthMiddleware, requireRole, csrf } from './middleware/auth.js';
import { createPathService } from './modules/path/service.js';
import { getGamificationSummary } from './modules/gamification/service.js';
import { courseRoutes } from './modules/courses/routes.js';
import { adminCourseRoutes } from './modules/courses/adminRoutes.js';
import { adminRoutes } from './modules/admin/routes.js';
import { internalRoutes } from './modules/internal/routes.js';
import { createCourseService } from './modules/courses/service.js';
import { idSchema, progressResponseSchema } from '@typeflow/shared';
import { getValidatedContent } from './modules/generation/content.js';
import { parse } from './middleware/validate.js';

/**
 * Selects real English words from the validated word lists that exercise
 * the learner's weakest or due keys while staying within their unlocked keys.
 */
function buildWeakWords(keys, wordLists = [], limit = 8) {
  if (!Array.isArray(keys) || !Array.isArray(wordLists) || wordLists.length === 0) {
    return [];
  }
  const practiced = keys.filter((row) => (Number(row.attempts) || 0) > 0 || row.reviewDue);
  if (practiced.length === 0) {
    return [];
  }
  const sortedWeakKeys = [...practiced]
    .sort((a, b) => ((a.accuracy ?? 100) - (b.accuracy ?? 100)) || ((b.avgMs ?? 0) - (a.avgMs ?? 0)))
    .slice(0, 4)
    .map((row) => row.key);
  const weakSet = new Set(sortedWeakKeys);
  const allowedSet = new Set(keys.map((row) => row.key));
  const candidates = [];
  const seen = new Set();

  for (const list of wordLists) {
    for (const rawWord of list.words || []) {
      const word = String(rawWord).toLowerCase();
      if (word.length < 3 || seen.has(word)) continue;
      const chars = [...word];
      if (!chars.every((ch) => allowedSet.has(ch))) continue;
      const hits = chars.filter((ch) => weakSet.has(ch)).length;
      if (hits === 0) continue;
      seen.add(word);
      candidates.push({ word, hits });
    }
  }

  candidates.sort((a, b) => b.hits - a.hits || a.word.length - b.word.length);
  return candidates.slice(0, limit).map((entry) => entry.word);
}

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
  router.post('/sessions/placement/skip', authenticate, requireRole('STUDENT'), csrf(deps.config), async (req, res) => {
    res.json(await path.skipPlacement(req.user.id));
  });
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
      if (endpoint === '/path' || endpoint === '/path/keyboard') {
        const contentBundle = endpoint === '/path' ? await getValidatedContent().catch(() => null) : null;
        const weakWords = endpoint === '/path'
          ? buildWeakWords(data.keys, contentBundle?.wordLists)
          : undefined;
        return res.json({
          groups: data.groups,
          keys: data.keys,
          recommendation: data.recommendation,
          ...(weakWords ? { weakWords } : {}),
        });
      }
      res.json({ user: data.user, streak: data.streak, dailyGoal: data.dailyGoal, recommendation: data.recommendation, recentSessions: data.recentSessions });
    });
  }
  router.use('/admin/courses', adminCourseRoutes(deps));
  router.use('/admin', adminRoutes(deps));
  return router;
}
