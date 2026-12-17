/**
 * Unauthenticated Guest Practice experience (Task 11 — Practice slice, Decision 0010, SYS-67).
 *
 * Allows visitors to try desktop English QWERTY typing immediately with instant
 * local metrics (Net WPM, Raw Accuracy, Final Accuracy) and zero protected API calls.
 * Clearly communicates guest limitations (Dashboard, Courses, Progress, Achievements,
 * and Profile require an account) and enforces desktop physical-keyboard guidance on
 * narrow/touch viewports (SRS 2.2, SYS-55).
 */
import { useState } from 'react';
import { useTranslation } from '../../i18n/useTranslation.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useViewportGuard } from '../typing/hooks/useViewportGuard.js';
import { TypingSessionPage } from '../typing/pages/TypingSessionPage.jsx';
import { DeviceGuidance } from '../../components/layout/DeviceGuidance.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import {
  KeyboardIcon,
  PlayIcon,
  LockIcon,
  ArrowRightIcon,
  CheckIcon,
} from '../../components/ui/Icons.jsx';
import {
  GUEST_PASSAGES,
  getGuestPassageById,
  getNextGuestPassage,
} from './guestPassages.js';

const LOCKED_FEATURES = [
  'guest.lockedDashboard',
  'guest.lockedCourses',
  'guest.lockedProgress',
  'guest.lockedAchievements',
  'guest.lockedProfile',
];

/**
 * Render the guest practice selector, active typing stage, and account-upgrade prompts.
 *
 * @param {object} props
 * @param {() => void} props.onRegister Navigate to registration.
 * @param {() => void} props.onLogin Navigate to login.
 * @param {() => void} props.onDashboard Navigate signed-in users back to their dashboard.
 * @param {() => void} props.onHome Navigate back to the landing page.
 */
export function GuestPracticePage({
  onRegister,
  onLogin,
  onDashboard,
  onHome,
}) {
  const { t, isRTL } = useTranslation();
  const { status, user } = useAuth();
  const { canInitiateSession } = useViewportGuard({ mode: 'practice' });

  const [selectedPassageId, setSelectedPassageId] = useState(
    GUEST_PASSAGES[0].id,
  );
  const [activeAttempt, setActiveAttempt] = useState(null);
  const [showDeviceGuidance, setShowDeviceGuidance] = useState(false);

  const selectedPassage = getGuestPassageById(selectedPassageId);

  /** Start a fresh local guest attempt or show desktop guidance on narrow/touch devices. */
  function startAttempt(passageId) {
    if (!canInitiateSession) {
      setShowDeviceGuidance(true);
      return;
    }
    const passage = getGuestPassageById(passageId);
    setSelectedPassageId(passage.id);
    setActiveAttempt({
      attemptKey: `${passage.id}-${Date.now()}`,
      passage,
    });
  }

  /** Advance to the next curated passage and begin a fresh guest attempt. */
  function handleNextPassage() {
    const next = getNextGuestPassage(
      activeAttempt?.passage?.id ?? selectedPassageId,
    );
    startAttempt(next.id);
  }

  // Active guest typing stage + instant local result screen.
  if (activeAttempt) {
    return (
      <TypingSessionPage
        key={activeAttempt.attemptKey}
        sessionId={activeAttempt.attemptKey}
        mode={t('guest.modeLabel')}
        assignedText={activeAttempt.passage.text}
        isFixture
        isGuest
        onExit={() => setActiveAttempt(null)}
        onGuestRegister={onRegister}
        onNextPassage={handleNextPassage}
      />
    );
  }

  return (
    <div className="bg-page py-8 sm:py-12">
      <div className="mx-auto flex w-full max-w-[var(--content-max)] flex-col gap-8 px-4 sm:px-6 xl:px-8">
        {/* Header */}
        <header className="flex flex-col gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-learning-accent/25 bg-learning-soft px-3 py-1 text-xs font-bold text-learning-strong">
              <KeyboardIcon size={14} aria-hidden="true" />
              <span>{t('guest.badge')}</span>
            </span>
            <h1 className="font-display text-[32px] font-bold leading-[44px] tracking-tight text-ink max-md:text-[24px] max-md:leading-[32px]">
              {t('guest.title')}
            </h1>
            <p className="mt-2 text-base leading-relaxed text-muted">
              {t('guest.description')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {status === 'authenticated' ? (
              <button
                type="button"
                onClick={onDashboard}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-action-primary px-5 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover"
              >
                <span>
                  {user?.role === 'admin'
                    ? t('nav.admin')
                    : t('sessionFlow.returnToDashboard')}
                </span>
                <ArrowRightIcon
                  size={16}
                  className={isRTL ? 'rotate-180' : ''}
                  aria-hidden="true"
                />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onLogin}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-border-control bg-surface px-5 text-sm font-bold text-ink transition-colors hover:border-learning-accent hover:bg-learning-soft hover:text-learning-strong"
                >
                  {t('nav.login')}
                </button>
                <button
                  type="button"
                  onClick={onRegister}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-action-primary px-5 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover"
                >
                  {t('guest.createAccount')}
                </button>
              </>
            )}
          </div>
        </header>

        {/* Main 2-column layout: Passage Picker + Limitations/Benefits Rail */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,_1fr)_320px]">
          {/* Passage Picker & Launch Card */}
          <section
            aria-labelledby="guest-passages-heading"
            className="tf-panel relative overflow-hidden rounded-card border border-border-subtle bg-surface p-5 shadow-card sm:p-7"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-learning-accent via-learning-accent/60 to-transparent"
            />
            <div className="mb-5">
              <h2
                id="guest-passages-heading"
                className="font-display text-xl font-bold text-ink"
              >
                {t('guest.choosePassageTitle')}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {t('guest.choosePassageDescription')}
              </p>
            </div>

            <div
              className="mb-6 grid grid-cols-1 gap-3"
              role="radiogroup"
              aria-labelledby="guest-passages-heading"
            >
              {GUEST_PASSAGES.map((passage) => {
                const isSelected = passage.id === selectedPassage.id;
                return (
                  <button
                    key={passage.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setSelectedPassageId(passage.id)}
                    className={[
                      'flex min-h-11 w-full cursor-pointer flex-col gap-2 rounded-control border-2 p-4 text-start transition-colors',
                      isSelected
                        ? 'border-learning-accent bg-learning-soft/70'
                        : 'border-border-subtle bg-page/60 hover:border-border-control hover:bg-surface',
                    ].join(' ')}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-display text-base font-bold text-ink">
                        {isSelected && (
                          <span className="inline-flex size-5 items-center justify-center rounded-full bg-learning-accent text-learning-foreground">
                            <CheckIcon size={12} aria-hidden="true" />
                          </span>
                        )}
                        <span>{t(passage.titleKey)}</span>
                      </span>
                      <span
                        className="rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 font-mono text-xs font-bold text-learning-strong"
                        lang="en"
                        dir="ltr"
                      >
                        {passage.focusLabel}
                      </span>
                    </div>
                    <p className="text-sm text-muted">
                      {t(passage.descriptionKey)}
                    </p>
                    <p
                      className="rounded-lg border border-border-subtle bg-surface px-3 py-2 font-mono text-sm text-ink [font-variant-ligatures:none]"
                      lang="en"
                      dir="ltr"
                    >
                      {passage.text}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border-subtle pt-5">
              <p className="text-xs text-muted">{t('guest.localOnlyNote')}</p>
              <button
                type="button"
                onClick={() => startAttempt(selectedPassage.id)}
                className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-action-primary px-7 text-base font-bold text-action-foreground shadow-primary transition hover:bg-action-hover"
              >
                <PlayIcon size={18} aria-hidden="true" />
                <span>{t('guest.startPractice')}</span>
              </button>
            </div>
          </section>

          {/* Guest Limitations & Account Upgrade Rail */}
          <aside className="flex flex-col gap-5">
            <section
              aria-labelledby="guest-limits-heading"
              className="tf-panel rounded-card border border-border-subtle bg-surface p-5 shadow-card sm:p-6"
            >
              <div className="mb-3 flex items-center gap-2.5">
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-subtle text-ink">
                  <LockIcon size={18} aria-hidden="true" />
                </span>
                <h2
                  id="guest-limits-heading"
                  className="font-display text-lg font-bold text-ink"
                >
                  {t('guest.limitsTitle')}
                </h2>
              </div>
              <p className="mb-4 text-sm leading-relaxed text-muted">
                {t('guest.limitsDescription')}
              </p>
              <ul className="mb-5 flex list-none flex-col gap-2.5 p-0 text-sm text-ink">
                {LOCKED_FEATURES.map((key) => (
                  <li key={key} className="flex items-start gap-2.5">
                    <LockIcon
                      size={15}
                      className="mt-1 shrink-0 text-muted"
                      aria-hidden="true"
                    />
                    <span>{t(key)}</span>
                  </li>
                ))}
              </ul>
              {status !== 'authenticated' && (
                <button
                  type="button"
                  onClick={onRegister}
                  className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-border-control bg-surface px-4 text-sm font-bold text-ink transition-colors hover:border-learning-accent hover:bg-learning-soft hover:text-learning-strong"
                >
                  <span>{t('guest.unlockWithAccount')}</span>
                  <ArrowRightIcon
                    size={15}
                    className={isRTL ? 'rotate-180' : ''}
                    aria-hidden="true"
                  />
                </button>
              )}
            </section>

            <button
              type="button"
              onClick={onHome}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-border-subtle bg-surface px-4 text-sm font-bold text-muted transition-colors hover:border-border-control hover:text-ink"
            >
              {t('guest.backHome')}
            </button>
          </aside>
        </div>
      </div>

      <Dialog
        open={showDeviceGuidance}
        onClose={() => setShowDeviceGuidance(false)}
        label={t('device.title')}
        className="m-auto w-[calc(100%_-_2rem)] max-w-135 rounded-dialog p-2"
      >
        <DeviceGuidance
          onBack={() => setShowDeviceGuidance(false)}
          backLabel={t('common.close')}
        />
      </Dialog>
    </div>
  );
}
