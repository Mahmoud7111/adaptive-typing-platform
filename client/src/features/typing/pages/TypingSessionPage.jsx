// Existing typing lifecycle and recorder; shared confirmations only control presentation.
import { useState, useEffect, useRef, useMemo } from 'react';
import { usePreferences } from '../../../context/preferences.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { KeystrokeRecorder } from '../engine/keystrokeRecorder.js';
import {
  computeLiveMetrics,
  computeOfficialResults,
} from '../engine/liveMetrics.js';
import { useViewportGuard } from '../hooks/useViewportGuard.js';
import { DeviceGuidance } from '../../../components/layout/DeviceGuidance.jsx';
import { TypingStage } from '../components/TypingStage.jsx';
import { KeyboardGuide } from '../components/KeyboardGuide.jsx';
import { HandGuide } from '../components/HandGuide.jsx';
import { OfficialResult } from '../../result/OfficialResult.jsx';
import { AppearanceSelector } from '../../../components/controls/AppearanceSelector.jsx';
import { LanguageSelector } from '../../../components/controls/LanguageSelector.jsx';
import {
  PlayIcon,
  PauseIcon,
  RotateCcwIcon,
  ArrowLeftIcon,
} from '../../../components/ui/Icons.jsx';
import { useSubmitSession } from '../hooks/useSubmitSession.js';
import { ErrorMessage } from '../../../components/ErrorMessage.jsx';
import { ConfirmDialog } from '../../../components/ConfirmDialog.jsx';

export function TypingSessionPage({
  sessionId = 'session-101',
  mode = 'Adaptive Practice',
  assignedText = 'asdf jkl; asdf jkl; fdsa ;lkj asdf jkl; reed feed seek keel free',
  durationMs = null,
  isFixture = true,
  isGuest = false,
  controller,
  onRetrySession,
  onNextLesson,
  onGuestRegister,
  onNextPassage,
  isActive = true,
  onExit,
  onViewProgress,
}) {
  const submission = useSubmitSession(controller);
  const { largeText, setLargeText, reducedPressure, setReducedPressure } =
    usePreferences();
  const { t, isRTL } = useTranslation();

  // FE-30: viewport guard — tracks narrow viewports (< 1024px) and touch-primary devices.
  // The recorder stays mounted; this only controls initiation blocking, guidance, and mode pause rules.
  const { showGuidance, canInitiateSession, pauseAllowed, isAssessmentMode } =
    useViewportGuard({ mode });
  const modeLabel =
    mode === 'practice' || mode === 'Adaptive Practice'
      ? t('practice.cardTitle')
      : mode;

  // Engine state
  const [buffer, setBuffer] = useState('');
  const [totalInserts, setTotalInserts] = useState(0);
  const [correctInserts, setCorrectInserts] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [showHandGuide, setShowHandGuide] = useState(true);
  const isSubmitting = !isFixture && submission.isSubmitting;
  const [fixtureCompleted, setFixtureCompleted] = useState(false);
  const isCompleted = isFixture
    ? fixtureCompleted
    : submission.status === 'completed';
  const [fixtureResult, setFixtureResult] = useState(null);
  const officialResult = isFixture
    ? fixtureResult
    : submission.result
      ? {
          ...submission.result.metrics,
          durationMs: submission.result.metrics.activeDurationMs,
          xpEarned: submission.result.xpEarned,
          streakDays: submission.result.streak,
          passed: submission.result.passed,
          courseEffect: submission.result.courseEffect ?? null,
        }
      : null;
  const inputLocked = !isFixture && submission.inputLocked;

  // Dialog states
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);

  // Monotonic recorder ref
  const recorderRef = useRef(null);
  const autoPausedRef = useRef(false);
  const timerIntervalRef = useRef(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const timedAutoSubmittedRef = useRef(false);

  // Initialise recorder once per session
  useEffect(() => {
    recorderRef.current = new KeystrokeRecorder();
    autoPausedRef.current = false;
    timedAutoSubmittedRef.current = false;
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [sessionId]);

  useEffect(() => {
    if (
      pauseAllowed &&
      !isActive &&
      buffer.length > 0 &&
      !isPaused &&
      !isCompleted &&
      !inputLocked
    ) {
      recorderRef.current?.recordPause();
      autoPausedRef.current = true;
      // Pause the recorder when navigation or narrow-viewport guidance hides a learning session.
      // Assessment modes (placement/timed) must continue timing without pausing (SRS 8.3).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsPaused(true);
    } else if (isActive && autoPausedRef.current && isPaused) {
      recorderRef.current?.recordResume();
      autoPausedRef.current = false;
      setIsPaused(false);
    }
  }, [pauseAllowed, isActive, buffer.length, isPaused, isCompleted, inputLocked]);

  // Active elapsed timer: in assessment modes, timing continues even when focus or
  // viewport visibility changes (isActive false) so tests obey SRS 8.3 no-pause rules.
  useEffect(() => {
    const shouldTick =
      buffer.length > 0 &&
      !isPaused &&
      !isCompleted &&
      !inputLocked &&
      (isActive || isAssessmentMode);

    if (shouldTick) {
      timerIntervalRef.current = setInterval(() => {
        if (recorderRef.current) {
          setElapsedMs(recorderRef.current.getElapsedMs());
        }
      }, 200);
    } else {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    }
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [buffer.length, isPaused, isCompleted, inputLocked, isActive, isAssessmentMode]);

  // Handle Printable Character Input
  const handleCharInput = (char) => {
    // FE-30: block new input on incompatible viewports to protect the event buffer
    // from accidental on-screen keyboard activity. Practice sessions can be paused;
    // assessment modes continue timing but input remains blocked until viewport widens.
    if (!canInitiateSession && buffer.length === 0) return;
    if (isCompleted || isPaused || !isActive || isSubmitting || inputLocked)
      return;

    const currentPos = buffer.length;
    if (currentPos >= assignedText.length) return;

    const expectedChar = assignedText[currentPos];
    const isCorrect = char === expectedChar;

    // Record monotonic event
    recorderRef.current?.recordInsert(char);
    if (!isFixture) controller.setPhase('typing');

    const newBuffer = buffer + char;
    setBuffer(newBuffer);
    setTotalInserts((prev) => prev + 1);
    if (isCorrect) {
      setCorrectInserts((prev) => prev + 1);
    }

    // Check completion condition
    if (newBuffer.length >= assignedText.length) {
      handleComplete(
        newBuffer,
        totalInserts + 1,
        correctInserts + (isCorrect ? 1 : 0),
      );
    }
  };

  // Handle End-of-Buffer Backspace
  const handleBackspace = () => {
    if (
      buffer.length === 0 ||
      isCompleted ||
      isPaused ||
      !isActive ||
      isSubmitting ||
      inputLocked
    )
      return;

    recorderRef.current?.recordBackspace();
    setBuffer((prev) => prev.slice(0, -1));
  };

  // Toggle Pause (valid pause intervals are excluded from duration; disabled in assessment modes)
  const togglePause = () => {
    if (!pauseAllowed || isCompleted || inputLocked) return;
    if (isPaused) {
      recorderRef.current?.recordResume();
      setIsPaused(false);
      if (!isFixture) controller.setPhase('typing');
    } else {
      recorderRef.current?.recordPause();
      setIsPaused(true);
      if (!isFixture) controller.setPhase('paused');
    }
  };

  /** Freeze only wire events/timing; official scoring always comes from the API. */
  const handleComplete = async (
    finalBuffer,
    finalTotalInserts,
    finalCorrectInserts,
  ) => {
    if (isFixture) {
      const result = computeOfficialResults({
        totalInserts: finalTotalInserts,
        correctInserts: finalCorrectInserts,
        buffer: finalBuffer,
        assignedText,
        activeDurationMs: recorderRef.current?.getElapsedMs() ?? 0,
      });
      setFixtureResult({ ...result, sample: true });
      setFixtureCompleted(true);
      return;
    }
    const payload = recorderRef.current.getSubmissionPayload(sessionId);
    await submission.submit({
      events: payload.events,
      finishTimeMs: payload.finishTime,
    });
  };

  // Restart attempt
  const handleRestart = () => {
    if (!isFixture) {
      setShowRestartConfirm(false);
      void onRetrySession();
      return;
    }
    recorderRef.current?.reset();
    setBuffer('');
    setTotalInserts(0);
    setCorrectInserts(0);
    setElapsedMs(0);
    setIsPaused(false);
    setFixtureCompleted(false);
    setShowRestartConfirm(false);
  };

  // Next expected key for keyboard guide
  const nextChar =
    buffer.length < assignedText.length ? assignedText[buffer.length] : '';

  const remainingMs =
    mode === 'timed' && durationMs > 0
      ? Math.max(0, durationMs - elapsedMs)
      : null;

  const handleCompleteRef = useRef(null);
  useEffect(() => {
    handleCompleteRef.current = handleComplete;
  });

  // Auto-submit a timed test once its server-captured duration expires.
  useEffect(() => {
    if (
      mode !== 'timed' ||
      !(durationMs > 0) ||
      buffer.length === 0 ||
      isCompleted ||
      isSubmitting ||
      inputLocked ||
      timedAutoSubmittedRef.current
    ) {
      return;
    }
    if (elapsedMs >= durationMs) {
      timedAutoSubmittedRef.current = true;
      void handleCompleteRef.current?.(buffer, totalInserts, correctInserts);
    }
  }, [
    mode,
    durationMs,
    elapsedMs,
    buffer,
    totalInserts,
    correctInserts,
    isCompleted,
    isSubmitting,
    inputLocked,
  ]);

  // Live Provisional Metrics (Net WPM with error penalty + 1s ramp guard)
  const live = useMemo(() => {
    return computeLiveMetrics({
      totalInserts,
      correctInserts,
      bufferLength: buffer.length,
      buffer,
      assignedText,
      activeDurationMs: elapsedMs,
    });
  }, [totalInserts, correctInserts, buffer, assignedText, elapsedMs]);

  // If the server rejects a completed attempt (e.g. too short or above max WPM),
  // transition cleanly to the result screen with provisional metrics and Try again
  // instead of leaving the typing surface locked at 100%.
  const rejectedCompletedResult = useMemo(() => {
    if (
      isFixture ||
      submission.error?.code !== 'INVALID_SUBMISSION' ||
      buffer.length < assignedText.length
    ) {
      return null;
    }
    const provisional = computeOfficialResults({
      totalInserts,
      correctInserts,
      buffer,
      assignedText,
      activeDurationMs: elapsedMs,
    });
    return {
      ...provisional,
      sample: true,
      passed: false,
      courseEffect: submission.courseContext
        ? {
            enrollmentId: submission.courseContext.enrollmentId,
            lessonId: submission.courseContext.lessonId,
            lessonCompleted: false,
            courseCompleted: false,
            nextLessonId: null,
          }
        : null,
    };
  }, [
    isFixture,
    submission.error,
    submission.courseContext,
    buffer,
    assignedText,
    totalInserts,
    correctInserts,
    elapsedMs,
  ]);

  // Render Official Result on completion (or provisional Try-again result if rejected)
  const isPlacement =
    typeof mode === 'string' && mode.toLowerCase().includes('placement');
  const displayResult =
    isCompleted && officialResult ? officialResult : rejectedCompletedResult;
  if (displayResult) {
    return (
      <>
        {!isFixture &&
          submission.error &&
          submission.error.code !== 'INVALID_SUBMISSION' && (
            <ErrorMessage error={submission.error} />
          )}
        <OfficialResult
          result={displayResult}
          assignedText={assignedText}
          typedText={buffer}
          isOfficial={!displayResult.sample}
          isGuest={isGuest}
          showRewards={!isPlacement && !displayResult.sample && !isGuest}
          xpEarned={displayResult.xpEarned}
          streakDays={displayResult.streakDays}
          onContinue={onExit}
          onNextLesson={onNextLesson}
          onGuestRegister={onGuestRegister}
          onNextPassage={onNextPassage}
          onViewProgress={onViewProgress}
          reason={
            isFixture || displayResult.sample
              ? undefined
              : t('sessionFlow.savedResultReason')
          }
          busy={['starting', 'submitting'].includes(submission.status)}
          onRetry={isFixture ? handleRestart : onRetrySession}
        />
      </>
    );
  }

  const progressPercent = Math.min(
    100,
    Math.round((buffer.length / assignedText.length) * 100),
  );

  return (
    <div className="min-h-screen bg-page">
      {/* Study Shell Top Bar */}
      <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-white/15 bg-inverse px-4 py-3 text-on-inverse sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => {
              if (buffer.length > 0) setShowExitConfirm(true);
              else onExit();
            }}
            className="flex min-h-11 items-center gap-1.5 rounded-control border-0 bg-transparent px-3 text-[14px] font-bold text-on-inverse hover:bg-surface/10"
          >
            <ArrowLeftIcon
              size={18}
              className={[isRTL ? 'rotate-180' : 'transform-none']
                .filter(Boolean)
                .join(' ')}
            />
            <span>{t('common.exit')}</span>
          </button>

          <span className="rounded-control bg-surface/10 px-3 py-1.5 text-[12px] font-bold text-on-inverse" lang="en" dir="ltr">
            {modeLabel}
          </span>
        </div>

        {/* View Options & Preferences */}
        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3.5">
          {/* Large Text Toggle */}
          <button
            type="button"
            onClick={() => setLargeText(!largeText)}
            className={[
              'min-h-11 rounded-control border border-white/30 px-3 text-[13px] text-on-inverse',
              largeText
                ? 'bg-white/20 font-extrabold'
                : 'bg-transparent font-medium',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-pressed={largeText}
          >
            {t('typing.largeText')}: {largeText ? t('typing.on') : t('typing.off')}
          </button>

          <button
            type="button"
            onClick={() => setShowHandGuide(visible => !visible)}
            aria-pressed={showHandGuide}
            className={[
              'min-h-11 rounded-control border border-white/30 px-3 text-[13px] text-on-inverse',
              showHandGuide ? 'bg-white/20 font-bold' : 'bg-transparent font-medium',
            ].join(' ')}
          >
            {t('typing.handGuide')}: {showHandGuide ? t('typing.on') : t('typing.off')}
          </button>

          {/* Reduced Pressure Toggle */}
          <button
            type="button"
            onClick={() => setReducedPressure(!reducedPressure)}
            className={[
              'min-h-11 rounded-control border border-white/30 px-3 text-[13px] text-on-inverse',
              reducedPressure
                ? 'bg-white/20 font-extrabold'
                : 'bg-transparent font-medium',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-pressed={reducedPressure}
          >
            {t('typing.reducedPressure')}: {reducedPressure ? t('typing.on') : t('typing.off')}
          </button>

          <LanguageSelector compact />
          <AppearanceSelector compact />
        </div>
      </div>

      {/* Main 960px Study Stage */}
      <div className="relative mx-auto max-w-[var(--study-max)] p-4 sm:p-6">
        {/* Activity Header matching Figma 06 Active typing (node 9:91) */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-[4px] border-t-[3px] border-t-learning-accent bg-[#242E3E] p-4 text-[#F5F3F0] sm:p-5">
          <div>
            <h1 className="mb-1 font-display text-[22px] leading-[32px] font-bold text-[#F5F3F0] rtl:font-arabic">
              {t('practice.cardTitle')}
            </h1>
            <p className="text-[14px] text-[#F5F3F0]/85">
              {t('practice.description')}
            </p>
          </div>

          {/* Live Provisional Metrics Bar */}
          {!reducedPressure ? (
            <div className="flex items-center gap-4 rounded-control border border-border-subtle bg-surface px-4 py-2.5 text-ink shadow-card">
              <div className="text-end">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted">
                  {t('typing.liveProvisional')}
                </div>
                <div className="[direction:ltr]! text-left! [unicode-bidi:isolate] font-mono! flex items-center gap-3 text-[18px] font-extrabold [font-variant-numeric:tabular-nums]">
                  {remainingMs !== null && (() => {
                    const totalSec = Math.ceil(remainingMs / 1000);
                    return (
                      <span className="rounded-control bg-learning-soft px-2 py-0.5 text-learning-strong" data-testid="timed-countdown">
                        {Math.floor(totalSec / 60)}:
                        {String(totalSec % 60).padStart(2, '0')}
                      </span>
                    );
                  })()}
                  <span className="text-ink">{live.formattedNetWpm} WPM</span>
                  <span className="text-success-text">
                    {live.formattedRawAccuracy}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-[12px] text-[#F5F3F0]/85 italic">
              {t('typing.timerContinues')}
            </div>
          )}
        </div>

        {/* Immediate progress feedback matching Figma 06 Active typing (node 9:94) */}
        <div className="mb-5">
          <div className="mb-1.5 flex items-center justify-between text-xs text-muted">
            <span className="font-semibold">{t('courses.progressLabel')}</span>
            <span dir="ltr" className="font-mono tabular-nums">
              {buffer.length} / {assignedText.length}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-border-subtle">
            <div
              className="h-full bg-learning-accent"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* FE-30: Narrow viewport / touch-device guidance.
            Rendered inside the study shell so the recorder stays mounted and
            the existing event buffer is preserved. The student can dismiss this
            by widening the viewport or switching to a keyboard-primary device.
            Assessment modes do not pause; practice is auto-paused above. */}
        {showGuidance && !isCompleted && (
          <div
            className="mb-5 rounded-card border border-warning-text/30 bg-warning-soft p-4 text-warning-text text-sm"
            role="alert"
            aria-live="polite"
          >
            <DeviceGuidance
              onBack={onExit}
              backLabel={t('typingGuidance.backToDashboard')}
            />
          </div>
        )}

        {/* Interactive Typing Surface */}
        <TypingStage
          assignedText={assignedText}
          buffer={buffer}
          onCharInput={handleCharInput}
          onBackspace={handleBackspace}
          isActive={isActive && !isCompleted && !isSubmitting && !inputLocked}
          isPaused={isPaused}
          inputLabel={t('typing.inputLabel')}
        />

        {!isFixture &&
          submission.error &&
          submission.error.code !== 'INVALID_SUBMISSION' && (
            <ErrorMessage
              error={submission.error}
              onRetry={submission.canRetry ? submission.retry : undefined}
              retrying={isSubmitting}
            />
          )}
        {!isFixture && ['expired', 'abandoned'].includes(submission.status) && (
          <p role="alert" className="mt-4 text-error-text">
            {t(`sessionFlow.${submission.status}`)}
          </p>
        )}

        {/* Controls Bar — kept directly below TypingStage so blur never shifts Pause/Restart */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-3">
            {pauseAllowed && (
              <button
                type="button"
                onClick={togglePause}
                className="inline-flex min-h-11 items-center justify-center gap-2 font-body rtl:font-arabic font-bold text-ink bg-surface border-2 border-border-control rounded-full cursor-pointer no-underline [transition:background-color_var(--motion-fast),_border-color_var(--motion-fast)] enabled:hover:bg-subtle enabled:hover:border-ink disabled:border-border-subtle disabled:text-disabled-text disabled:cursor-not-allowed py-0 px-4 text-[14px]"
              >
                {isPaused ? <PlayIcon size={16} /> : <PauseIcon size={16} />}
                <span>{isPaused ? t('typing.resume') : t('typing.pause')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowRestartConfirm(true)}
              className="inline-flex min-h-11 items-center justify-center gap-2 font-body rtl:font-arabic font-bold text-ink bg-surface border-2 border-border-control rounded-full cursor-pointer no-underline [transition:background-color_var(--motion-fast),_border-color_var(--motion-fast)] enabled:hover:bg-subtle enabled:hover:border-ink disabled:border-border-subtle disabled:text-disabled-text disabled:cursor-not-allowed py-0 px-4 text-[14px]"
            >
              <RotateCcwIcon size={16} />
              <span>{t('common.restart')}</span>
            </button>
          </div>

          <div className="text-[13px] text-muted">
            {buffer.length === 0
              ? t('typing.startPrompt')
              : t('typing.charactersProgress', {
                  current: buffer.length,
                  total: assignedText.length,
                })}
          </div>
        </div>

        {/* Physical QWERTY Keyboard Guide with overlaid Hand Guide */}
        <KeyboardGuide
          nextChar={nextChar}
          overlay={
            showHandGuide ? (
              <HandGuide
                nextChar={nextChar}
                label={t('typing.handGuideDescription')}
                overlay
              />
            ) : null
          }
        />

        {/* Pause Overlay */}
        {isPaused && (
          <div className="absolute inset-0 bg-overlay [backdrop-filter:blur(3px)] rounded-card flex flex-col items-center justify-center z-50">
            <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card [transition:translate_var(--motion-fast),_box-shadow_var(--motion-fast),_border-color_var(--motion-fast)] text-center max-w-90">
              <div className="mb-4 text-learning-strong">
                <PauseIcon size={36} />
              </div>
              <h2 className="font-display rtl:font-arabic leading-[34px] font-bold text-[20px] mb-2">
                {t('typing.pausedTitle')}
              </h2>
              <p className="text-muted text-[14px] mb-5">
                {t('typing.pausedState')}
              </p>
              <button
                type="button"
                onClick={togglePause}
                className="inline-flex items-center justify-center gap-2 h-12 py-0 px-6 font-body rtl:font-arabic text-[16px] font-bold text-action-foreground bg-action-primary border-0 rounded-full cursor-pointer no-underline shadow-primary [transition:background-color_var(--motion-fast),_box-shadow_var(--motion-fast)] enabled:hover:bg-action-hover enabled:active:bg-action-pressed enabled:active:shadow-none disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed disabled:shadow-none w-full"
              >
                <PlayIcon size={18} />
                <span>{t('typing.resume')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Submitting Loading Overlay */}
        {isSubmitting && (
          <div className="absolute inset-0 bg-overlay rounded-card flex flex-col items-center justify-center z-60 text-on-inverse">
            <div className="text-[18px] font-bold">
              {t('typing.submitting')}
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={showExitConfirm}
        title={t('interfaceStates.exitTitle')}
        description={t('typing.abandonWarning')}
        confirmLabel={t('common.exit')}
        onCancel={() => setShowExitConfirm(false)}
        onConfirm={onExit}
        destructive
      />
      <ConfirmDialog
        open={showRestartConfirm}
        title={t('interfaceStates.restartTitle')}
        description={t('typing.restartWarning')}
        confirmLabel={t('common.restart')}
        onCancel={() => setShowRestartConfirm(false)}
        onConfirm={handleRestart}
      />
    </div>
  );
}
