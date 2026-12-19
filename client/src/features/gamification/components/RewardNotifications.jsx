/**
 * Accessible, deduplicated official reward toast notifications rendered outside
 * active typing. Uses pure CSS transitions + @starting-style for symmetric
 * top-center overlay entry/exit, pauses auto-dismiss on hover or keyboard focus,
 * and degrades cleanly under prefers-reduced-motion,
 * prefers-reduced-transparency, and user reducedPressure preferences.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../hooks/useAuth.js';
import { useRewards } from '../../../hooks/useRewards.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { FlameIcon, TrophyIcon, XIcon } from '../../../components/ui/Icons.jsx';

const TOAST_AUTO_DISMISS_MS = 5000;
const TOAST_EXIT_MS = 260;

/**
 * Individual toast item owning its own hover/focus-pausable auto-dismiss timer
 * and symmetric exit transition so stacked toasts retarget independently.
 *
 * @param {object} props Toast item properties.
 * @param {object} props.event Deduplicated reward event payload.
 * @param {string} props.label Localized status message.
 * @param {boolean} props.reducedMotion Whether user reducedPressure is enabled.
 * @param {string} props.dismissLabel Accessible label for the close button.
 * @param {(id: string) => void} props.onDismiss Callback to remove the event from context.
 * @returns {import('react').ReactElement} Accessible toast list item.
 */
function RewardToastItem({
  event,
  label,
  reducedMotion,
  dismissLabel,
  onDismiss,
}) {
  const [exiting, setExiting] = useState(false);
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(TOAST_AUTO_DISMISS_MS);
  const startedAtRef = useRef(0);
  const dismissTimerRef = useRef(null);
  const exitTimerRef = useRef(null);

  const triggerExit = useCallback(() => {
    if (exitTimerRef.current) {
      return;
    }
    if (reducedMotion) {
      onDismiss(event.id);
      return;
    }
    setExiting(true);
    exitTimerRef.current = setTimeout(() => {
      onDismiss(event.id);
    }, TOAST_EXIT_MS);
  }, [event.id, onDismiss, reducedMotion]);

  useEffect(() => {
    if (exiting || paused) {
      return undefined;
    }
    startedAtRef.current = Date.now();
    dismissTimerRef.current = setTimeout(() => {
      triggerExit();
    }, remainingRef.current);

    return () => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [exiting, paused, triggerExit]);

  useEffect(
    () => () => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
      }
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
      }
    },
    [],
  );

  const isStreak = event.type === 'streak';

  return (
    <li
      data-exiting={exiting ? 'true' : undefined}
      data-paused={paused ? 'true' : undefined}
      data-reduced={reducedMotion ? 'true' : undefined}
      data-tone={isStreak ? 'streak' : 'reward'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setPaused(false);
        }
      }}
      className="tf-toast pointer-events-auto"
    >
      <div
        role="status"
        className="flex min-w-0 flex-1 items-center gap-3 font-semibold"
      >
        <span
          className={[
            'inline-flex size-9 shrink-0 items-center justify-center rounded-xl',
            isStreak
              ? 'bg-streak-panel text-streak-text'
              : 'bg-reward-soft text-reward-text',
          ].join(' ')}
          aria-hidden="true"
        >
          {isStreak ? <FlameIcon size={17} /> : <TrophyIcon size={17} />}
        </span>
        <span className="wrap-anywhere text-sm leading-snug text-ink">
          {label}
        </span>
      </div>
      <button
        type="button"
        onClick={triggerExit}
        aria-label={dismissLabel}
        className="tf-toast-dismiss inline-flex size-8 shrink-0 items-center justify-center rounded-control border border-transparent text-muted"
      >
        <XIcon size={15} />
      </button>
      {!reducedMotion && (
        <span
          aria-hidden="true"
          className="tf-toast-progress"
          style={{ '--tf-toast-duration': `${TOAST_AUTO_DISMISS_MS}ms` }}
        />
      )}
    </li>
  );
}

/**
 * Render the cross-page stack of official reward notifications.
 *
 * @returns {import('react').ReactElement | null} Live toast region or null when empty.
 */
export function RewardNotifications() {
  const { notifications, dismissNotification, clearNotifications } =
    useRewards();
  const { user } = useAuth();
  const { t } = useTranslation();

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
      className="pointer-events-none fixed start-0 end-0 top-4 z-50 mx-auto flex w-[min(28rem,calc(100vw-2rem))] flex-col gap-2.5"
    >
      {notifications.length > 1 && (
        <button
          type="button"
          onClick={clearNotifications}
          className="tf-pressable pointer-events-auto self-center rounded-full border border-border-subtle bg-surface/90 px-3.5 py-1.5 text-xs font-bold text-muted shadow-card backdrop-blur-md hover:border-border-control hover:bg-subtle hover:text-ink"
        >
          {t('achievements.dismissAll')}
        </button>
      )}

      <ul className="flex flex-col gap-2.5">
        {notifications.map((event) => (
          <RewardToastItem
            key={event.id}
            event={event}
            label={labelFor(event)}
            reducedMotion={reducedMotion}
            dismissLabel={t('achievements.dismissNotification')}
            onDismiss={dismissNotification}
          />
        ))}
      </ul>
    </section>
  );
}
