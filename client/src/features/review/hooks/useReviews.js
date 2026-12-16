/**
 * TanStack Query hook for due spaced-repetition reviews and insufficient-coverage
 * explanations (FE-17, SYS-16-23). Server owns final review scheduling and outcomes.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../hooks/useAuth.js';
import { queryKeys } from '../../../lib/queryKeys.js';
import {
  fetchDueReviews,
  setReviewScenario,
  getReviewScenario,
  resetPlacementReviewFixtureState,
} from '../../../api/path.js';

/**
 * Read owner-scoped due review queue and insufficient-evidence keys.
 */
export function useReviews() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const ownerId = user?.id || 'student-default';
  const [scenario, setScenarioState] = useState(getReviewScenario());

  const query = useQuery({
    queryKey: queryKeys.reviews(ownerId),
    queryFn: ({ signal }) => fetchDueReviews(ownerId, { signal }),
    staleTime: 30 * 1000,
  });

  const setScenario = (nextScenario) => {
    setReviewScenario(nextScenario);
    setScenarioState(nextScenario);
    queryClient.invalidateQueries({
      queryKey: queryKeys.reviews(ownerId),
    });
  };

  const resetFixture = () => {
    resetPlacementReviewFixtureState();
    setScenarioState('weak_review');
    queryClient.invalidateQueries({
      queryKey: queryKeys.reviews(ownerId),
    });
  };

  return {
    queue: query.data?.queue ?? null,
    isFixture: query.data?.isFixture ?? true,
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    scenario,
    setScenario,
    resetFixture,
  };
}
