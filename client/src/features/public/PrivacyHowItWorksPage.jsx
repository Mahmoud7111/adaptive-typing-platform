/**
 * Public Privacy & How It Works page documenting TypeFlow's official scoring,
 * adaptive practice vs. deterministic courses, Guest Mode boundaries, and
 * account privacy controls.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { useAuth } from '../../hooks/useAuth.js';
import { PublicFooter } from '../../components/layout/PublicFooter.jsx';
import {
  ArrowRightIcon,
  CheckIcon,
  KeyboardIcon,
  LockIcon,
  ShieldIcon,
} from '../../components/ui/Icons.jsx';

/**
 * Render the public Privacy & How It Works reference page accessible from
 * `/privacy` and `/how-it-works`.
 */
export function PrivacyHowItWorksPage() {
  const { t, isRTL } = useTranslation();
  const { status, user } = useAuth();
  const accountDestination = status === 'authenticated'
    ? user?.role === 'admin'
      ? '/admin'
      : '/dashboard'
    : '/register';

  const howItWorksItems = [
    {
      id: 'scoring',
      step: '01',
      icon: CheckIcon,
      title: t('publicPages.privacy.howScoringTitle'),
      body: t('publicPages.privacy.howScoringBody'),
    },
    {
      id: 'adaptation',
      step: '02',
      icon: KeyboardIcon,
      title: t('publicPages.privacy.howAdaptationTitle'),
      body: t('publicPages.privacy.howAdaptationBody'),
    },
    {
      id: 'guest',
      step: '03',
      icon: ShieldIcon,
      title: t('publicPages.privacy.howGuestTitle'),
      body: t('publicPages.privacy.howGuestBody'),
    },
  ];

  const privacyPoints = [
    {
      id: 'stored',
      title: t('publicPages.privacy.dataStoredTitle'),
      body: t('publicPages.privacy.dataStoredBody'),
    },
    {
      id: 'keystrokes',
      title: t('publicPages.privacy.keystrokeRetentionTitle'),
      body: t('publicPages.privacy.keystrokeRetentionBody'),
    },
    {
      id: 'auth',
      title: t('publicPages.privacy.authSecurityTitle'),
      body: t('publicPages.privacy.authSecurityBody'),
    },
    {
      id: 'control',
      title: t('publicPages.privacy.accountControlTitle'),
      body: t('publicPages.privacy.accountControlBody'),
    },
  ];

  return (
    <div className="tf-public-surface tf-page-enter flex min-h-full flex-col bg-page text-ink">
      <div className="mx-auto w-full max-w-[var(--content-max)] flex-1 px-4 py-12 sm:px-6 lg:py-16 xl:px-8">
        <header className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface px-4 py-1.5 text-xs font-bold tracking-wide text-learning-strong shadow-card">
            <span className="landing-pill-dot tf-beacon-dot" aria-hidden="true" />
            {t('publicPages.privacy.eyebrow')}
          </span>
          <h1 className="mt-5 font-display rtl:font-arabic text-3xl font-extrabold tracking-[-0.025em] text-ink sm:text-5xl sm:leading-[1.1]">
            {t('publicPages.privacy.title')}
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
            {t('publicPages.privacy.lead')}
          </p>
        </header>

        <section
          aria-labelledby="how-it-works-heading"
          className="mt-14"
        >
          <h2
            id="how-it-works-heading"
            className="font-display rtl:font-arabic text-2xl font-extrabold tracking-tight text-ink"
          >
            {t('publicPages.privacy.howHeading')}
          </h2>
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            {howItWorksItems.map((item, index) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.id}
                  style={{ '--tf-stagger-index': index }}
                  className="tf-card-interactive tf-stagger-item flex flex-col gap-3.5 rounded-card border border-border-subtle bg-surface p-6 sm:p-7"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex size-11 items-center justify-center rounded-xl bg-learning-soft text-learning-strong">
                      <Icon size={20} />
                    </div>
                    <span
                      className="font-mono text-xs font-bold text-muted"
                      dir="ltr"
                      aria-hidden="true"
                    >
                      {item.step}
                    </span>
                  </div>
                  <h3 className="font-display rtl:font-arabic text-lg font-bold tracking-tight text-ink">
                    {item.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-muted">
                    {item.body}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        <section
          aria-labelledby="privacy-policy-heading"
          className="mt-14 rounded-card border border-border-subtle bg-surface p-6 sm:p-9"
        >
          <div className="flex items-center gap-3.5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-learning-soft text-learning-strong">
              <LockIcon size={20} />
            </div>
            <h2
              id="privacy-policy-heading"
              className="font-display rtl:font-arabic text-2xl font-extrabold tracking-tight text-ink"
            >
              {t('publicPages.privacy.privacyHeading')}
            </h2>
          </div>

          <div className="mt-7 grid gap-5 md:grid-cols-2">
            {privacyPoints.map((point) => (
              <article
                key={point.id}
                className="rounded-2xl border border-border-subtle bg-subtle/50 p-5 sm:p-6"
              >
                <h3 className="font-display rtl:font-arabic text-base font-bold text-ink">
                  {point.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {point.body}
                </p>
              </article>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-5 border-t border-border-subtle pt-6">
            <Link to={accountDestination} className="landing-primary tf-pressable">
              {status === 'authenticated'
                ? t('nav.dashboard')
                : t('landing.start')}
              <ArrowRightIcon
                size={19}
                className={isRTL ? 'rotate-180' : ''}
              />
            </Link>
            <Link to="/practice" className="landing-secondary tf-pressable">
              {t('guest.tryAsGuest')}
            </Link>
            <Link to="/about" className="landing-text-link">
              {t('nav.about')}
            </Link>
          </div>
        </section>
      </div>

      <PublicFooter />
    </div>
  );
}
