/**
 * TanStack Query hooks for optional diagnostic placement, skipping to beginner entry,
 * and course-specific entry check recommendations (FE-17, SYS-16-23, SYS-60-61).
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../hooks/useAuth.js';
import { queryKeys } from '../../../lib/queryKeys.js';
import {
  fetchPlacementState,
  skipPlacement,
  fetchCourseEntryCheck,
  setPlacementScenario,
  getPlacementScenario,
  resetPlacementReviewFixtureState,
} from '../../../api/path.js';

/**
 * Read owner-scoped placement eligibility and expose skip mutation + scenario switcher.
 * Skipping or completing placement prevents repeat prompts on future logins.
 */
export function usePlacement() {
  const { user, csrfToken } = useAuth();
  const queryClient = useQueryClient();
  const ownerId = user?.id || 'student-default';
  const [scenario, setScenarioState] = useState(getPlacementScenario());

  const query = useQuery({
    queryKey: queryKeys.placement(ownerId),
    queryFn: ({ signal }) => fetchPlacementState(ownerId, { signal }),
    staleTime: 30 * 1000,
  });

  const skipMutation = useMutation({
    mutationFn: () => skipPlacement(ownerId, csrfToken),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.placement(ownerId), data);
      queryClient.invalidateQueries({
        queryKey: ['owner', ownerId, 'course-entry-check'],
      });
    },
  });

  const setScenario = (nextScenario) => {
    setPlacementScenario(nextScenario);
    setScenarioState(nextScenario);
    queryClient.invalidateQueries({
      queryKey: queryKeys.placement(ownerId),
    });
    queryClient.invalidateQueries({
      queryKey: ['owner', ownerId, 'course-entry-check'],
    });
  };

  const resetFixture = () => {
    resetPlacementReviewFixtureState();
    setScenarioState('novice');
    queryClient.invalidateQueries({
      queryKey: queryKeys.placement(ownerId),
    });
    queryClient.invalidateQueries({
      queryKey: ['owner', ownerId, 'course-entry-check'],
    });
  };

  return {
    placement: query.data?.placement ?? null,
    isFixture: query.data?.isFixture ?? true,
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    skipPlacement: skipMutation.mutateAsync,
    isSkipping: skipMutation.isPending,
    skipError: skipMutation.error,
    scenario,
    setScenario,
    resetFixture,
  };
}

/**
 * Read course-specific entry check status (reused evidence, targeted check, or beginner entry).
 *
 * @param {string} courseId Target course identifier.
 */
export function useCourseEntryCheck(courseId) {
  const { user } = useAuth();
  const ownerId = user?.id || 'student-default';

  const query = useQuery({
    queryKey: courseId
      ? queryKeys.courseEntryCheck(ownerId, courseId)
      : ['owner', ownerId, 'course-entry-check', 'none'],
    queryFn: ({ signal }) => fetchCourseEntryCheck(ownerId, courseId, { signal }),
    enabled: Boolean(courseId),
    staleTime: 30 * 1000,
  });

  return {
    entryCheck: query.data?.entryCheck ?? null,
    isFixture: query.data?.isFixture ?? true,
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
