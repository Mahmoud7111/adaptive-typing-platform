/**
 * TanStack Query hook for the Review queue derived from the server-owned
 * GET /api/v1/path key evidence profile. Surfaces only the worst 3 practiced
 * characters so the learner can immediately drill the keys holding them back.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../hooks/useAuth.js';
import { queryKeys } from '../../../lib/queryKeys.js';
import { fetchLearningPath } from '../../../api/path.js';

const MAX_WORST_REVIEW_KEYS = 3;

/**
 * Select the worst 3 practiced characters from server key evidence, ranked by
 * lowest accuracy first, then slowest latency, then overdue retention status.
 *
 * @param {object|undefined} pathData Response from GET /api/v1/path.
 * @returns {object|null} Normalized review queue summary with at most 3 keys.
 */
function buildLiveReviewQueue(pathData) {
  if (!pathData) return null;
  const keys = Array.isArray(pathData.keys) ? pathData.keys : [];
  const candidates = [];

  for (const row of keys) {
    const attempts = Number(row.attempts) || 0;
    if (attempts <= 0 && !row.reviewDue) continue;

    const keyUpper = String(row.key || '').toUpperCase();
    const accuracy = row.accuracy == null ? null : Math.round(row.accuracy * 10) / 10;
    const latencyMs = row.avgMs == null ? null : Math.round(row.avgMs);
    const isDue = Boolean(row.reviewDue);

    candidates.push({
      id: `review-${row.key}`,
      key: row.key,
      label: `Key ${keyUpper}`,
      status: isDue ? 'due' : 'weak',
      accuracy,
      latencyMs,
      sampleCount: attempts,
      reason: isDue
        ? 'Mastered key is due for spaced-repetition retention check.'
        : accuracy != null
          ? `Accuracy ${accuracy}%${latencyMs != null ? ` · ${latencyMs} ms avg latency` : ''} across ${attempts} attempts.`
          : `Recorded across ${attempts} attempts.`,
    });
  }

  // Rank worst keys first: lowest accuracy, then highest latency, then overdue status.
  candidates.sort((a, b) => {
    const accDiff = (a.accuracy ?? 100) - (b.accuracy ?? 100);
    if (accDiff !== 0) return accDiff;
    const latDiff = (b.latencyMs ?? 0) - (a.latencyMs ?? 0);
    if (latDiff !== 0) return latDiff;
    if (a.status !== b.status) return a.status === 'due' ? -1 : 1;
    return a.key.localeCompare(b.key);
  });

  const dueItems = candidates.slice(0, MAX_WORST_REVIEW_KEYS);

  return {
    dueItems,
    weakWords: Array.isArray(pathData.weakWords) ? pathData.weakWords : [],
    insufficientCoverageItems: [],
    reason: pathData.recommendation?.reason || null,
  };
}

/**
 * Read live owner-scoped worst-3 review queue from GET /api/v1/path.
 */
export function useReviews() {
  const { user } = useAuth();
  const ownerId = user?.id;

  const query = useQuery({
    queryKey: ownerId ? queryKeys.reviews(ownerId) : ['disabled', 'reviews'],
    queryFn: ({ signal }) => fetchLearningPath({ signal }),
    enabled: Boolean(ownerId),
    staleTime: 30 * 1000,
  });

  const queue = useMemo(() => buildLiveReviewQueue(query.data), [query.data]);

  return {
    queue,
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
