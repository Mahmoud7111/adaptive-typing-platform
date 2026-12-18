/**
 * Present physical desktop keyboard requirements cleanly when a visitor opens
 * typing practice on a touch or narrow (<1024px) viewport. Never creates or
 * mutates typing session assignments.
 */
import { useTranslation } from '../../i18n/useTranslation.js';
import { MonitorIcon, KeyboardIcon, ArrowLeftIcon } from '../ui/Icons.jsx';

/**
 * Render physical-keyboard device guidance. The route owner supplies the back
 * action so dismissing guidance or leaving an attempt stays decoupled.
 *
 * @param {object} props Component properties.
 * @param {() => void} props.onBack Action invoked by the return button.
 * @param {string} [props.backLabel] Optional custom button label.
 * @returns {import('react').ReactElement} Device guidance panel.
 */
export function DeviceGuidance({ onBack, backLabel }) {
  const { t, isRTL } = useTranslation();

  return (
    <div className="mx-auto flex min-w-0 max-w-135 flex-col items-center justify-center rounded-card border border-border-subtle bg-surface px-5 py-8 text-center shadow-card wrap-anywhere sm:p-10">
      <div
        className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-warning-soft text-warning-text"
        aria-hidden="true"
      >
        <KeyboardIcon size={32} />
      </div>

      <h2 className="mb-3 font-display rtl:font-arabic text-2xl font-extrabold tracking-tight text-ink">
        {t('typing.deviceGuidanceTitle')}
      </h2>

      <p className="mb-6 max-w-105 text-base leading-relaxed text-muted">
        {t('typing.deviceGuidanceDesc')}
      </p>

      <div className="mb-7 w-full rounded-2xl border border-border-subtle bg-subtle/60 p-5 text-start text-sm leading-relaxed">
        <div className="mb-2.5 flex items-center gap-2.5 font-bold text-ink">
          <MonitorIcon size={18} />
          <span>{t('typingGuidance.minimumRequirements')}</span>
        </div>
        <ul className="m-0 list-disc space-y-1.5 ps-5 text-muted">
          <li>{t('typingGuidance.desktopRequirement')}</li>
          <li>{t('typingGuidance.keyboardRequirement')}</li>
          <li>{t('typingGuidance.viewportRequirement')}</li>
        </ul>
      </div>

      <button
        type="button"
        onClick={onBack}
        className="tf-pressable inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-control bg-action-primary px-6 font-body rtl:font-arabic text-base font-bold text-action-foreground shadow-primary enabled:hover:bg-action-hover enabled:active:bg-action-pressed disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-text"
      >
        <ArrowLeftIcon
          size={18}
          className={isRTL ? 'rotate-180' : undefined}
        />
        <span>{backLabel ?? t('typingGuidance.backToDashboard')}</span>
      </button>
    </div>
  );
}
