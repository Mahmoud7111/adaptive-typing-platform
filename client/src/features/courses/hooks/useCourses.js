import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../hooks/useAuth.js';
import { queryKeys } from '../../../lib/queryKeys.js';
import {
  fetchCourses,
  fetchCourseById,
  fetchMyEnrollments,
  enrollCourse,
} from '../../../api/courses.js';

/**
 * Normalize catalog filter values so equivalent inputs share one cache key.
 * @param {object} [filters={}]
 * @returns {{ search: string, level: string, topic: string, tag: string, status: string }}
 */
function normalizeCatalogFilters(filters = {}) {
  return {
    search: typeof filters.search === 'string' ? filters.search.trim() : '',
    level: filters.level || 'all',
    topic: filters.topic || 'all',
    tag: typeof filters.tag === 'string' ? filters.tag.trim() : '',
    status: filters.status || 'published',
  };
}

/**
 * Hook to query published courses catalog with filters.
 *
 * @param {object} [filters={}] Filter options (search, level, topic, tag, status)
 * @param {object} [options={}] Query options such as `enabled`
 */
export function useCourses(filters = {}, { enabled = true } = {}) {
  const normalized = normalizeCatalogFilters(filters);
  return useQuery({
    queryKey: queryKeys.courses(normalized),
    queryFn: ({ signal }) => fetchCourses(normalized, { signal }),
    enabled,
    staleTime: 60 * 1000,
  });
}

/**
 * Hook to query a single course detail by ID or slug.
 *
 * @param {string} courseId Course identifier
 */
export function useCourseDetail(courseId) {
  return useQuery({
    queryKey: courseId ? queryKeys.course(courseId) : ['public', 'course', 'none'],
    queryFn: ({ signal }) => fetchCourseById(courseId, { signal }),
    enabled: Boolean(courseId),
    staleTime: 60 * 1000,
  });
}

/**
 * Hook to query the authenticated student's enrolled courses.
 * Disabled when unauthenticated or when signed in as an admin.
 */
export function useMyCourses() {
  const { user } = useAuth();
  const isStudent = Boolean(user?.id && user?.role?.toLowerCase() === 'student');

  return useQuery({
    queryKey: isStudent ? queryKeys.myCourses(user.id) : ['my-courses-disabled'],
    queryFn: ({ signal }) => fetchMyEnrollments({ signal }),
    enabled: isStudent,
    staleTime: 30 * 1000,
  });
}

/**
 * Mutation hook to enroll in a course.
 */
export function useEnrollCourse() {
  const queryClient = useQueryClient();
  const { csrfToken, user } = useAuth();

  return useMutation({
    mutationFn: (courseId) => enrollCourse(courseId, { csrfToken }),
    onSuccess: (_data, courseId) => {
      // Invalidate owned enrollments, catalog, detail, and course path so UI refreshes immediately.
      if (user?.id) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.myCourses(user.id),
        });
        if (courseId) {
          queryClient.invalidateQueries({
            queryKey: queryKeys.coursePath(user.id, courseId),
          });
        }
      }
      queryClient.invalidateQueries({
        queryKey: ['public', 'courses'],
      });
      if (courseId) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.course(courseId),
        });
      }
    },
  });
}
