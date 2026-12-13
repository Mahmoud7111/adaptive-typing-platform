/**
 * Parameterized administrative analytics service (BE-22, SYS-33, SYS-44).
 *
 * Computes window-bounded aggregates with explicit denominators, mode-separated
 * speed/accuracy metrics, allowlisted sort/filter options, and safe numeric
 * serialization. Raw private keystroke logs and user PII are never queried or
 * returned by this module.
 */

import {
  analyticsFiltersSchema,
  analyticsResponseSchema,
} from '@typeflow/shared';
import { HttpError } from '../../middleware/validate.js';

/** Fixed calendar day lengths for each allowlisted reporting window. */
export const ANALYTICS_WINDOW_DAYS = Object.freeze({
  '7d': 7,
  '30d': 30,
  '90d': 90,
});

/** Canonical display order so learning and assessment modes stay clearly separated. */
const CANONICAL_MODE_ORDER = [
  'placement',
  'lesson',
  'practice',
  'review',
  'timed',
  'certified',
];

const MS_PER_DAY = 86_400_000;

/**
 * Rounds a finite numeric value to a fixed number of decimal places,
 * guaranteeing JSON-safe JS numbers (never BigInt, Decimal strings, or NaN).
 *
 * @param {number|null|undefined} value Raw numeric value.
 * @param {number} [decimals=2] Decimal places to preserve.
 * @returns {number|null} Rounded finite number or null when unavailable.
 */
export function serializeNumeric(value, decimals = 2) {
  if (value === null || value === undefined) {
    return null;
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return null;
  }
  const factor = 10 ** decimals;
  return Math.round(numeric * factor) / factor;
}

/**
 * Computes the arithmetic mean of finite numeric values, returning null when
 * the denominator is zero so unavailable metrics are never fabricated as 0.
 *
 * @param {Array<number|null|undefined>} values Sample values.
 * @param {number} [decimals=2] Decimal places.
 * @returns {number|null}
 */
function meanOrNull(values, decimals = 2) {
  let sum = 0;
  let count = 0;

  for (const value of values) {
    if (value === null || value === undefined) {
      continue;
    }
    const numeric = Number(value);
    if (Number.isFinite(numeric)) {
      sum += numeric;
      count += 1;
    }
  }

  if (count === 0) {
    return null;
  }
  return serializeNumeric(sum / count, decimals);
}

/**
 * Resolves explicit UTC `[windowStart, windowEnd]` boundaries for an allowlisted
 * analytics window.
 *
 * @param {'7d'|'30d'|'90d'} windowKey
 * @param {Date} referenceNow
 * @returns {{ windowDays: number, windowStart: Date, windowEnd: Date }}
 */
export function resolveAnalyticsWindow(windowKey, referenceNow = new Date()) {
  const windowDays = ANALYTICS_WINDOW_DAYS[windowKey];
  if (!windowDays) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Unsupported analytics window');
  }
  const windowEnd = new Date(referenceNow.getTime());
  const windowStart = new Date(windowEnd.getTime() - windowDays * MS_PER_DAY);
  return { windowDays, windowStart, windowEnd };
}

/**
 * Sorts aggregated problem-key rows using strictly allowlisted sort fields and
 * deterministic tie-breaking.
 *
 * @param {Array<{ key: string, errorCount: number, attemptCount: number, errorRate: number|null }>} rows
 * @param {'errorRate'|'errorCount'|'attemptCount'|'key'} sortBy
 * @param {'asc'|'desc'} sortOrder
 * @returns {Array<{ key: string, errorCount: number, attemptCount: number, errorRate: number|null }>}
 */
function sortProblemKeys(rows, sortBy, sortOrder) {
  const direction = sortOrder === 'asc' ? 1 : -1;

  return [...rows].sort((a, b) => {
    if (sortBy === 'key') {
      return a.key.localeCompare(b.key) * direction;
    }

    const left = a[sortBy] ?? -1;
    const right = b[sortBy] ?? -1;
    if (left !== right) {
      return (left - right) * direction;
    }

    if (b.errorCount !== a.errorCount) {
      return b.errorCount - a.errorCount;
    }
    if (b.attemptCount !== a.attemptCount) {
      return b.attemptCount - a.attemptCount;
    }
    return a.key.localeCompare(b.key);
  });
}

/**
 * Aggregates sanitized session rows (without raw logs or PII) into the strict
 * `analyticsResponseSchema` payload.
 *
 * @param {object} params
 * @param {Array<object>} params.sessions Sanitized TypingSession projections in window.
 * @param {'7d'|'30d'|'90d'} params.windowKey
 * @param {number} params.windowDays
 * @param {Date} params.windowStart
 * @param {Date} params.windowEnd
 * @param {'errorRate'|'errorCount'|'attemptCount'|'key'} params.sortBy
 * @param {'asc'|'desc'} params.sortOrder
 * @param {number} params.page
 * @param {number} params.pageSize
 * @returns {object} Validated analytics response DTO.
 */
export function buildAnalyticsReport({
  sessions,
  windowKey,
  windowDays,
  windowStart,
  windowEnd,
  sortBy,
  sortOrder,
  page,
  pageSize,
}) {
  const activeUserIds = new Set();
  const byMode = {};
  const completedByMode = new Map();
  const keyTotals = new Map();

  let completedTotal = 0;
  let aiPassCount = 0;
  let fallbackCount = 0;

  for (const session of sessions) {
    if (session.userId) {
      activeUserIds.add(session.userId);
    }

    const mode = String(session.mode || 'practice');
    byMode[mode] = (byMode[mode] ?? 0) + 1;

    if (session.source === 'llm' || session.source === 'cache') {
      aiPassCount += 1;
    } else if (session.source === 'fallback') {
      fallbackCount += 1;
    }

    if (!completedByMode.has(mode)) {
      completedByMode.set(mode, []);
    }

    if (session.status === 'completed') {
      completedTotal += 1;
      completedByMode.get(mode).push(session);

      const sessionProblemKeys = Array.isArray(session.result?.problemKeys)
        ? session.result.problemKeys
        : [];
      for (const entry of sessionProblemKeys) {
        if (!entry || typeof entry.key !== 'string' || entry.key.length === 0) {
          continue;
        }
        const errors = Number(entry.errors ?? 0);
        const attempts = Number(entry.attempts ?? 0);
        if (!Number.isFinite(errors) || !Number.isFinite(attempts)) {
          continue;
        }
        const existing = keyTotals.get(entry.key) ?? {
          key: entry.key,
          errorCount: 0,
          attemptCount: 0,
        };
        existing.errorCount += Math.max(0, Math.trunc(errors));
        existing.attemptCount += Math.max(0, Math.trunc(attempts));
        keyTotals.set(entry.key, existing);
      }
    }
  }

  const totalSessions = sessions.length;
  const completionRate = totalSessions === 0
    ? null
    : serializeNumeric(completedTotal / totalSessions, 4);

  const orderedModes = Object.keys(byMode).sort((a, b) => {
    const indexA = CANONICAL_MODE_ORDER.indexOf(a);
    const indexB = CANONICAL_MODE_ORDER.indexOf(b);
    if (indexA !== -1 && indexB !== -1) {
      return indexA - indexB;
    }
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;
    return a.localeCompare(b);
  });

  const speedByMode = orderedModes.map((mode) => {
    const completed = completedByMode.get(mode) ?? [];
    return {
      mode,
      sessionCount: completed.length,
      avgNetWpm: meanOrNull(completed.map((row) => row.netWpm), 2),
      avgGrossWpm: meanOrNull(completed.map((row) => row.grossWpm), 2),
      avgRawAccuracy: meanOrNull(completed.map((row) => row.rawAccuracy), 2),
      avgFinalAccuracy: meanOrNull(completed.map((row) => row.finalAccuracy), 2),
    };
  });

  const allProblemKeys = [...keyTotals.values()].map((entry) => ({
    key: entry.key,
    errorCount: entry.errorCount,
    attemptCount: entry.attemptCount,
    errorRate: entry.attemptCount === 0
      ? null
      : serializeNumeric(Math.min(1, entry.errorCount / entry.attemptCount), 4),
  }));

  const sortedProblemKeys = sortProblemKeys(allProblemKeys, sortBy, sortOrder);
  const totalProblemKeys = sortedProblemKeys.length;
  const offset = (page - 1) * pageSize;
  const pagedProblemKeys = sortedProblemKeys.slice(offset, offset + pageSize);

  const totalAssignments = totalSessions;
  const aiPassRate = totalAssignments === 0
    ? null
    : serializeNumeric(aiPassCount / totalAssignments, 4);
  const fallbackRate = totalAssignments === 0
    ? null
    : serializeNumeric(fallbackCount / totalAssignments, 4);

  return analyticsResponseSchema.parse({
    window: windowKey,
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    activeUsers: {
      count: activeUserIds.size,
      windowDays,
    },
    sessions: {
      total: totalSessions,
      byMode,
      completionRate,
    },
    speedByMode,
    problemKeys: pagedProblemKeys,
    generation: {
      totalAssignments,
      aiPassCount,
      fallbackCount,
      aiPassRate,
      fallbackRate,
    },
    pagination: {
      page,
      pageSize,
      total: totalProblemKeys,
    },
  });
}

/**
 * Creates the protected admin analytics service backed by parameterized Prisma queries.
 *
 * @param {{ database: object, now?: () => Date }} deps
 * @returns {{ getReport: (actorAdmin: object, rawFilters?: object) => Promise<object> }}
 */
export function createAnalyticsService({ database, now = () => new Date() }) {
  return {
    /**
     * Computes window-scoped administrative analytics for an active Admin actor.
     * Enforces ADMIN role and strictly selects only aggregate-safe session fields
     * (never raw keystroke logs, assigned text, or user PII).
     *
     * @param {object} actorAdmin Authenticated user from request context.
     * @param {object} [rawFilters] Query parameters validated against `analyticsFiltersSchema`.
     * @returns {Promise<object>} Validated `analyticsResponseSchema` payload.
     */
    async getReport(actorAdmin, rawFilters = {}) {
      if (actorAdmin?.role !== 'ADMIN') {
        throw new HttpError(403, 'FORBIDDEN', 'Admin role required');
      }

      const filters = analyticsFiltersSchema.parse(rawFilters);
      const { windowDays, windowStart, windowEnd } = resolveAnalyticsWindow(
        filters.window,
        now(),
      );

      const where = {
        startedAt: {
          gte: windowStart,
          lte: windowEnd,
        },
        ...(filters.mode ? { mode: filters.mode } : {}),
      };

      // Strictly project only non-PII, non-log aggregate fields.
      const sessions = await database.typingSession.findMany({
        where,
        select: {
          userId: true,
          mode: true,
          status: true,
          source: true,
          netWpm: true,
          grossWpm: true,
          rawAccuracy: true,
          finalAccuracy: true,
          result: true,
        },
      });

      return buildAnalyticsReport({
        sessions,
        windowKey: filters.window,
        windowDays,
        windowStart,
        windowEnd,
        sortBy: filters.sortBy,
        sortOrder: filters.sortOrder,
        page: filters.page,
        pageSize: filters.pageSize,
      });
    },
  };
}
