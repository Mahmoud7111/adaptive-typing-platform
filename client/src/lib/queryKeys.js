import { progressFiltersSchema, analyticsFiltersSchema } from '@typeflow/shared';

/**
 * Central TanStack Query cache addresses, not API URLs or permission checks.
 * Protected data is grouped by account so users cannot share cached results.
 * Keys contain IDs/resource names only; never tokens or raw typing events.
 */

/** Account prefix used to cancel/remove every protected query for one user. */
const owner = (ownerId) => {
  if (typeof ownerId !== 'string' || !ownerId.trim()) {
    throw new TypeError('An authenticated owner ID is required');
  }
  return ['owner', ownerId];
};

// Current endpoints accept no filters. Add explicit allowlists when their
// contracts are agreed; never cache filtered data under an unfiltered key.
// Return a fresh empty object so omitted filters and {} produce the same key.
function unfiltered(filters = {}) {
  if (
    !filters ||
    typeof filters !== 'object' ||
    Array.isArray(filters) ||
    Object.keys(filters).length
  ) {
    throw new TypeError('This endpoint has no agreed filters');
  }
  return {};
}

/** Validate and normalize draft progress filters so cache keys never collide. */
function normalizeProgressFilters(filters = {}) {
  const parsed = progressFiltersSchema.safeParse(filters);
  if (!parsed.success) {
    throw new TypeError('Invalid progress filter parameters');
  }
  return parsed.data;
}

/** Validate and normalize analytics filters so cache keys never collide. */
function normalizeAnalyticsFilters(filters = {}) {
  const parsed = analyticsFiltersSchema.safeParse(filters);
  if (!parsed.success) {
    throw new TypeError('Invalid analytics filter parameters');
  }
  return parsed.data;
}

/** Build a resource-specific factory: resource('progress')(userId, filters). */
const resource = (name) => (ownerId, filters) => [
  ...owner(ownerId),
  name,
  unfiltered(filters),
];

export const queryKeys = {
  // Bootstrap identity is the one ownerless query; AuthProvider clears it on logout.
  auth: { current: ['auth', 'me'] },
  owner,
  // Reserved for genuinely public data; private DTOs must use an owner key.
  public: (resourceName) => ['public', resourceName],
  dashboard: resource('dashboard'),
  path: resource('learning-path'),
  progress: resource('progress'),
  // Owner-scoped cache key for future/draft filtered progress queries.
  progressFiltered: (ownerId, filters = {}) => [
    ...owner(ownerId),
    'progress-filtered',
    normalizeProgressFilters(filters),
  ],
  gamification: resource('gamification'),
  adminAccess: resource('admin-access'),
  sessions: resource('sessions'),
  // Detail results need both the account and session ID to prevent collisions.
  session: (ownerId, sessionId) => {
    if (typeof sessionId !== 'string' || !sessionId.trim()) {
      throw new TypeError('A session ID is required');
    }
    return [...owner(ownerId), 'session', sessionId];
  },
  // Published courses catalog and details
  courses: (filters = {}) => ['public', 'courses', filters],
  course: (courseId) => {
    if (typeof courseId !== 'string' || !courseId.trim()) {
      throw new TypeError('A course ID is required');
    }
    return ['public', 'course', courseId];
  },
  // Student owned enrollments
  myCourses: resource('my-courses'),
  // Student placement state and due-review queue (owner-scoped)
  placement: resource('placement'),
  reviews: resource('reviews'),
  courseEntryCheck: (ownerId, courseId) => {
    if (typeof courseId !== 'string' || !courseId.trim()) {
      throw new TypeError('A course ID is required');
    }
    return [...owner(ownerId), 'course-entry-check', courseId];
  },
  // Student course path for an enrolled course
  coursePath: (ownerId, courseId) => {
    if (typeof courseId !== 'string' || !courseId.trim()) {
      throw new TypeError('A course ID is required');
    }
    return [...owner(ownerId), 'course-path', courseId];
  },
  // Admin course management and draft authoring (owner-scoped)
  adminCourses: (ownerId, filters = {}) => [...owner(ownerId), 'admin-courses', filters],
  adminCourse: (ownerId, courseId) => {
    if (typeof courseId !== 'string' || !courseId.trim()) {
      throw new TypeError('A course ID is required');
    }
    return [...owner(ownerId), 'admin-course', courseId];
  },
  // Owner-scoped cache key for draft analytics queries; window param is normalised.
  analytics: (ownerId, filters = {}) => [
    ...owner(ownerId),
    'analytics',
    normalizeAnalyticsFilters(filters),
  ],
  adminUsers: (ownerId, filters = {}) => [
    ...owner(ownerId),
    'admin-users',
    filters,
  ],
  adminContent: (ownerId) => [
    ...owner(ownerId),
    'admin-content',
  ],
  adminSettings: (ownerId) => [
    ...owner(ownerId),
    'admin-settings',
  ],
  adminAuditLogs: (ownerId, filters = {}) => [
    ...owner(ownerId),
    'admin-audit-logs',
    filters,
  ],
};
