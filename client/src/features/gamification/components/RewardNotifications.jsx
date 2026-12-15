// Accessible, deduplicated official reward toast notifications rendered outside
// active typing. Auto-dismisses after a short delay while allowing manual
// dismissal, and respects prefers-reduced-motion and reducedPressure.
import { useEffect, useRef } from 'react';
import { useAuth } from '../../../hooks/useAuth.js';
import { useRewards } from '../../../hooks/useRewards.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { FlameIcon, TrophyIcon, XIcon } from '../../../components/ui/Icons.jsx';

const TOAST_AUTO_DISMISS_MS = 5000;

export function RewardNotifications() {
  const { notifications, dismissNotification, clearNotifications } =
    useRewards();
  const { user } = useAuth();
  const { t } = useTranslation();
  const timersRef = useRef(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    const activeIds = new Set(notifications.map((event) => event.id));

    for (const [id, timerId] of timers.entries()) {
      if (!activeIds.has(id)) {
        clearTimeout(timerId);
        timers.delete(id);
      }
    }

    for (const event of notifications) {
      if (!timers.has(event.id)) {
        const timerId = setTimeout(() => {
          timers.delete(event.id);
          dismissNotification(event.id);
        }, TOAST_AUTO_DISMISS_MS);
        timers.set(event.id, timerId);
      }
    }
  }, [notifications, dismissNotification]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timerId of timers.values()) {
        clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  if (notifications.length === 0) {
    return null;
  }

  const reducedMotion = Boolean(user?.reducedPressure);

  const labelFor = (event) => {
    if (event.type === 'xp') {
      return t('achievements.notifyXp', { count: event.amount ?? 0 });
    }
    if (event.type === 'level') {
      return t('achievements.notifyLevel', { level: event.level ?? 1 });
    }
    if (event.type === 'streak') {
      return t('achievements.notifyStreak', { days: event.streak ?? 0 });
    }
    if (event.type === 'goal') {
      return t('achievements.notifyGoal');
    }
    if (event.type === 'badge') {
      return t('achievements.notifyBadge', { title: event.badgeTitle ?? '' });
    }
    return '';
  };

  return (
    <section
      aria-label={t('achievements.notificationsLabel')}
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 end-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {notifications.length > 1 && (
        <button
          type="button"
          onClick={clearNotifications}
          className="pointer-events-auto self-end rounded-full border border-border-control bg-surface px-3 py-1 text-xs font-bold text-muted shadow-card hover:bg-subtle hover:text-ink"
        >
          {t('achievements.dismissAll')}
        </button>
      )}

      <ul className="flex flex-col gap-2">
        {notifications.map((event) => {
          const isStreak = event.type === 'streak';
          return (
            <li
              key={event.id}
              className={[
                'pointer-events-auto flex items-center justify-between gap-3 rounded-card border border-reward-accent/40 bg-surface px-3.5 py-2.5 text-sm text-ink shadow-card',
                reducedMotion
                  ? 'transition-none'
                  : 'transition-opacity duration-200 motion-reduce:transition-none',
              ].join(' ')}
            >
              <div
                role="status"
                className="flex min-w-0 items-center gap-2.5 font-semibold"
              >
                <span
                  className={[
                    'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                    isStreak
                      ? 'bg-streak-panel text-streak-text'
                      : 'bg-reward-soft text-reward-text',
                  ].join(' ')}
                >
                  {isStreak ? (
                    <FlameIcon size={16} />
                  ) : (
                    <TrophyIcon size={16} />
                  )}
                </span>
                <span className="wrap-anywhere">{labelFor(event)}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissNotification(event.id)}
                aria-label={t('achievements.dismissNotification')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-transparent text-muted hover:border-border-control hover:bg-subtle hover:text-ink"
              >
                <XIcon size={15} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
