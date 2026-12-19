/**
 * Optional diagnostic placement and targeted entry-check page (FE-17, SYS-16-23, SYS-60).
 * Supports first-entry placement/skip, later resume, reused evidence, targeted checks,
 * and non-repeating completed state without awarding XP, mastery, or course completion.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { useAuth } from '../../hooks/useAuth.js';
import { usePlacement } from './hooks/usePlacement.js';
import { skipPlacementSession } from '../../api/sessions.js';
import { Loading } from '../../components/Loading.jsx';
import { ErrorMessage } from '../../components/ErrorMessage.jsx';
import {
  ShieldIcon,
  PlayIcon,
  CheckIcon,
  AlertCircleIcon,
  ArrowRightIcon,
  RotateCcwIcon,
} from '../../components/ui/Icons.jsx';

export function PlacementPage({ onStartPlacement }) {
  const { t } = useTranslation();
  const { csrfToken } = useAuth();
  const navigate = useNavigate();
  const {
    placement,
    isFixture,
    isPending,
    isError,
    error,
    refetch,
    skipPlacement,
    isSkipping,
    scenario,
    setScenario,
    resetFixture,
  } = usePlacement();

  const [actionNotice, setActionNotice] = useState(null);

  const handleStart = () => {
    if (typeof onStartPlacement === 'function') {
      onStartPlacement({
        mode: 'placement',
        serverPlacement: true,
      });
    }
  };

  const handleSkip = async () => {
    setActionNotice(null);
    try {
      if (csrfToken) {
        await skipPlacementSession(csrfToken);
      }
      await skipPlacement();
      setActionNotice({
        type: 'info',
        message:
          t('placement.skippedConfirmation') ||
          'Placement skipped. Approved beginner entry is ready; placement will not prompt again on every login.',
      });
    } catch (err) {
      setActionNotice({
        type: 'error',
        message: err?.message || t('placement.skipError') || 'Could not save skip preference.',
      });
    }
  };

  if (isPending) {
    return <Loading labelKey="placement.loading" />;
  }

  if (isError) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <ErrorMessage error={error} onRetry={refetch} />
      </div>
    );
  }

  if (!placement) {
    return null;
  }

  const statusConfig = {
    eligible: {
      badge: t('placement.statusEligible') || 'Optional First-Entry Placement',
      badgeClass: 'bg-learning-soft text-learning-strong',
      heading: t('placement.noviceHeading') || 'Find Your Comfortable Starting Point',
    },
    skipped: {
      badge: t('placement.statusSkipped') || 'Placement Declined — Beginner Entry',
      badgeClass: 'bg-subtle text-muted',
      heading: t('placement.skippedHeading') || 'Approved Beginner Entry Ready',
    },
    reused_evidence: {
      badge: t('placement.statusReused') || 'Shared Evidence Reused',
      badgeClass: 'bg-terrace-blue text-learning-strong border border-learning-accent/30',
      heading: t('placement.reusedHeading') || 'Existing Keyboard Evidence Already Applied',
    },
    targeted_check: {
      badge: t('placement.statusTargeted') || 'Targeted Entry Check Invited',
      badgeClass: 'bg-warning-soft text-warning-text',
      heading: t('placement.targetedHeading') || 'Optional Short Check for Sparse Keys',
    },
    completed: {
      badge: t('placement.statusCompleted') || 'Placement Recorded',
      badgeClass: 'bg-success-soft text-success-text',
      heading: t('placement.completedHeading') || 'Diagnostic Recommendation Active',
    },
    in_progress: {
      badge: t('placement.statusInProgress') || 'Placement In Progress',
      badgeClass: 'bg-learning-soft text-learning-strong',
      heading: t('placement.inProgressHeading') || 'Resume Your Diagnostic Placement',
    },
  };

  const currentMeta = statusConfig[placement.status] || statusConfig.eligible;

  const isCompletedState = placement.status === 'completed';

  return (
    <div className="tf-page-enter mx-auto max-w-4xl px-4 py-6 sm:px-6">
      {/* Reviewer Demonstration Scenario Switcher */}
      <aside
        aria-label="Placement reviewer controls"
        className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-control border border-border-subtle bg-subtle/70 px-4 py-2.5 text-[13px]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-ink">
            {t('placement.reviewerScenario') || 'Placement State (FE-17)'}:
          </span>
          <select
            value={scenario}
            onChange={(e) => {
              setActionNotice(null);
              setScenario(e.target.value);
            }}
            aria-label="Select placement state scenario"
            className="rounded-control border border-border-control bg-surface px-2.5 py-1 text-[13px] font-medium text-ink"
          >
            <option value="novice">{t('placement.scenarioNovice') || 'Novice (First-Entry Eligible)'}</option>
            <option value="skipped">{t('placement.scenarioSkipped') || 'Skipped Placement (Beginner Entry)'}</option>
            <option value="reused_evidence">{t('placement.scenarioReused') || 'Reused Shared Evidence'}</option>
            <option value="targeted_check">{t('placement.scenarioTargeted') || 'Targeted Entry Check'}</option>
            <option value="completed">{t('placement.scenarioCompleted') || 'Completed (No Login Repeat)'}</option>
            <option value="error">{t('placement.scenarioError') || 'Server Error (Retry)'}</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setActionNotice(null);
              resetFixture();
            }}
            className="inline-flex items-center gap-1 text-[12px] font-bold text-action-link underline"
          >
            <RotateCcwIcon size={12} aria-hidden="true" />
            <span>{t('common.reset') || 'Reset'}</span>
          </button>
        </div>

        {isFixture && (
          <span className="rounded bg-surface px-2 py-0.5 font-mono text-[11px] text-muted shadow-xs">
            {t('courses.frontendOnlyTag') || 'Frontend Preview'}
          </span>
        )}
      </aside>

      {/* Figma Navy Placement Hero Card */}
      <section className="tf-reveal mb-6 overflow-hidden rounded-[20px] border border-border-subtle bg-[#242E3E] p-6 text-[#F5F3F0] shadow-card sm:p-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              <img
                src="/brand/figma/c82f25d5855a6c5e.svg"
                alt=""
                width="18"
                height="14"
                aria-hidden="true"
                className="shrink-0"
              />
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${currentMeta.badgeClass}`}
              >
                <ShieldIcon size={13} aria-hidden="true" />
                <span>{currentMeta.badge}</span>
              </span>
            </div>

            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#F5F3F0] sm:text-[32px] sm:leading-[40px]">
              {currentMeta.heading}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#F5F3F0]/85 sm:text-base">
              {t('placement.subtitle') ||
                'Placement is optional and diagnostic only — it helps estimate your starting point without modifying rewards or course completion.'}
            </p>
          </div>

          <div className="hidden shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/5 p-4 md:flex">
            <img
              src="/brand/figma/694afef7d1670bab.svg"
              alt=""
              width="120"
              height="84"
              aria-hidden="true"
              className="h-20 w-auto object-contain"
            />
          </div>
        </div>
      </section>

      {/* Mandatory Diagnostic Guardrail Banner (SYS-60) */}
      <div
        role="note"
        className="tf-reveal mb-6 flex items-start gap-3 rounded-[16px] border border-learning-accent/30 bg-learning-soft/45 p-4 text-sm text-ink"
      >
        <ShieldIcon size={18} className="mt-0.5 shrink-0 text-learning-strong" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-bold text-learning-strong">
            {t('placement.noRewardsTitle') || 'Diagnostic Only — No XP, Key Mastery, or Course Completion'}
          </p>
          <p className="text-muted">
            {t('placement.noRewardsBody') ||
              'Placement checks never issue XP, badges, mastery ratings, or course completion. Declining placement opens approved beginner lessons without unlocking advanced prerequisites locally.'}
          </p>
        </div>
      </div>

      {/* Action Feedback Banner */}
      {actionNotice && (
        <div
          role={actionNotice.type === 'error' ? 'alert' : 'status'}
          className={`mb-6 flex items-center gap-2.5 rounded-[16px] border p-4 text-sm font-semibold ${
            actionNotice.type === 'error'
              ? 'border-error-border bg-error-soft text-error-text'
              : 'border-success-text/20 bg-success-soft text-success-text'
          }`}
        >
          {actionNotice.type === 'error' ? (
            <AlertCircleIcon size={18} aria-hidden="true" />
          ) : (
            <CheckIcon size={18} aria-hidden="true" />
          )}
          <span>{actionNotice.message}</span>
        </div>
      )}

      {/* Main Placement Recommendation Card */}
      <section
        className={`tf-reveal rounded-[20px] border p-6 shadow-card sm:p-7 ${
          isCompletedState
            ? 'border-success-text/25 bg-success-soft/35'
            : 'border-border-subtle bg-surface'
        }`}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-muted">
              {t('placement.recommendedStartLabel') || 'Recommended Entry Point'}
            </div>
            <h2 className="mt-1 font-display text-xl font-bold text-ink">
              {placement.recommendedStart}
            </h2>
          </div>

          {placement.provisionalLevel && (
            <span className="rounded-full border border-border-subtle bg-page px-3.5 py-1 text-xs font-bold capitalize text-ink shadow-xs">
              {t('placement.provisionalLevelLabel') || 'Provisional Level'}: {placement.provisionalLevel}
            </span>
          )}
        </div>

        <p className="mb-5 text-sm leading-relaxed text-muted">{placement.reason}</p>

        {/* Login-repeat transparency pill */}
        <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="rounded-full border border-border-subtle bg-page px-3 py-1 font-semibold text-ink">
            {placement.shouldPromptOnLogin
              ? t('placement.firstLoginPrompt') || 'First-entry prompt active (optional)'
              : t('placement.noRepeatLogin') || 'Will not re-prompt on future logins'}
          </span>
          <span className="rounded-full border border-border-subtle bg-page px-3 py-1 font-semibold text-ink">
            {t('placement.beginnerEntryOpen') || 'Approved beginner entry available'}
          </span>
        </div>

        {/* Target Keys Preview (LTR isolated) */}
        {placement.targetKeys?.length > 0 && (
          <div className="mb-6">
            <div className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">
              {t('placement.targetKeysLabel') || 'Sample Diagnostic Key Focus'}
            </div>
            <div className="flex flex-wrap gap-2" dir="ltr">
              {placement.targetKeys.map((keyChar) => (
                <kbd
                  key={keyChar}
                  className="inline-flex min-w-9 items-center justify-center rounded-lg border border-border-control bg-page px-2.5 py-1.5 font-mono text-xs font-bold uppercase text-ink shadow-xs"
                >
                  {keyChar}
                </kbd>
              ))}
            </div>
          </div>
        )}

        {/* Primary & Secondary Actions */}
        <div className="flex flex-wrap items-center gap-3">
          {(placement.status === 'eligible' ||
            placement.status === 'in_progress' ||
            placement.status === 'targeted_check') && (
            <button
              type="button"
              onClick={handleStart}
              className="tf-pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-action-primary px-6 text-sm font-bold text-action-foreground shadow-sm transition hover:bg-action-hover"
            >
              <PlayIcon size={15} aria-hidden="true" />
              <span>
                {placement.status === 'targeted_check'
                  ? t('placement.startTargetedCheck') || 'Start Targeted Entry Check'
                  : placement.status === 'in_progress'
                    ? t('placement.resumePlacement') || 'Resume Placement'
                    : t('placement.startPlacement') || 'Start Optional Placement'}
              </span>
            </button>
          )}

          {placement.status === 'eligible' && (
            <button
              type="button"
              onClick={handleSkip}
              disabled={isSkipping}
              className="tf-pressable inline-flex min-h-11 items-center gap-2 rounded-full border border-border-control bg-surface px-5 text-sm font-bold text-ink transition hover:bg-subtle disabled:opacity-50"
            >
              <span>
                {isSkipping
                  ? t('placement.skipping') || 'Saving…'
                  : t('placement.skipToBeginner') || 'Skip — Start Beginner Entry'}
              </span>
            </button>
          )}

          {(placement.status === 'skipped' ||
            placement.status === 'reused_evidence' ||
            placement.status === 'completed') && (
            <>
              <button
                type="button"
                onClick={() => navigate('/courses')}
                className="tf-pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-action-primary px-6 text-sm font-bold text-action-foreground shadow-sm transition hover:bg-action-hover"
              >
                <span>{t('placement.continueToCourses') || 'Continue to Courses'}</span>
                <ArrowRightIcon size={15} className="rtl:rotate-180" aria-hidden="true" />
              </button>

              {placement.status === 'skipped' && (
                <button
                  type="button"
                  onClick={handleStart}
                  className="tf-pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border-subtle px-4 text-xs font-bold text-muted transition hover:text-ink"
                >
                  <PlayIcon size={13} aria-hidden="true" />
                  <span>{t('placement.takeLaterAction') || 'Take Diagnostic Now Instead'}</span>
                </button>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
