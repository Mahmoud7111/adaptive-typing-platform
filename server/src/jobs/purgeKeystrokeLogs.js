/**
 * Expiry-based retention cleanup for raw keystroke logs and expired cached texts (SRS 10.4).
 * Deletes expired KeystrokeLog and PracticeText rows without altering retained
 * TypingSession metrics, results, or payload hashes.
 */

/**
 * Delete expired raw keystroke logs and expired PracticeText cache entries.
 * @param {object} database Prisma client.
 * @param {Date} [now] Cutoff timestamp.
 * @returns {Promise<{count: number, deletedLogsCount: number, deletedCacheCount: number}>}
 */
export async function purgeKeystrokeLogs(database, now = new Date()) {
  const logResult = await database.keystrokeLog.deleteMany({
    where: { expiresAt: { lte: now } },
  });
  const cacheResult = database.practiceText
    ? await database.practiceText.deleteMany({ where: { expiresAt: { lte: now } } })
    : { count: 0 };

  return {
    count: logResult.count,
    deletedLogsCount: logResult.count,
    deletedCacheCount: cacheResult.count,
  };
}

/**
 * Start simple hourly raw-log retention cleanup (kept for callers/tests not using runner.js).
 * @param {object} database Prisma client.
 * @returns {Function} Stop callback.
 */
export function startLogRetention(database) {
  const run = () =>
    purgeKeystrokeLogs(database).catch(() =>
      console.error('Raw-log cleanup failed; the next scheduled run will retry.'),
    );
  void run();
  const timer = setInterval(run, 3_600_000);
  timer.unref();
  return () => clearInterval(timer);
}
