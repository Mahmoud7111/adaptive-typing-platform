/**
 * Public Privacy & How It Works page documenting TypeFlow's official scoring,
 * adaptive practice vs. deterministic courses, Guest Mode boundaries, and
 * account privacy controls.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { useAuth } from '../../hooks/useAuth.js';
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
      icon: CheckIcon,
      title: t('publicPages.privacy.howScoringTitle'),
      body: t('publicPages.privacy.howScoringBody'),
    },
    {
      id: 'adaptation',
      icon: KeyboardIcon,
      title: t('publicPages.privacy.howAdaptationTitle'),
      body: t('publicPages.privacy.howAdaptationBody'),
    },
    {
      id: 'guest',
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
    <div className="bg-page text-ink">
      <div className="mx-auto w-full max-w-[var(--content-max)] px-4 py-12 sm:px-6 lg:py-16 xl:px-8">
        <header className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center rounded-full border border-border-subtle bg-surface px-3.5 py-1.5 text-xs font-bold tracking-wide text-action-link">
            {t('publicPages.privacy.eyebrow')}
          </span>
          <h1 className="mt-4 font-display rtl:font-arabic text-3xl font-bold tracking-tight text-ink sm:text-5xl">
            {t('publicPages.privacy.title')}
          </h1>
          <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
            {t('publicPages.privacy.lead')}
          </p>
        </header>

        <section
          aria-labelledby="how-it-works-heading"
          className="mt-12"
        >
          <h2
            id="how-it-works-heading"
            className="font-display rtl:font-arabic text-2xl font-bold text-ink"
          >
            {t('publicPages.privacy.howHeading')}
          </h2>
          <div className="mt-5 grid gap-6 lg:grid-cols-3">
            {howItWorksItems.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.id}
                  className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-6 shadow-card"
                >
                  <div className="flex size-10 items-center justify-center rounded-xl bg-info-soft text-action-link">
                    <Icon size={20} />
                  </div>
                  <h3 className="font-display rtl:font-arabic text-lg font-bold text-ink">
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
          className="mt-14 rounded-card border border-border-subtle bg-surface p-6 shadow-card sm:p-8"
        >
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-info-soft text-action-link">
              <LockIcon size={20} />
            </div>
            <h2
              id="privacy-policy-heading"
              className="font-display rtl:font-arabic text-2xl font-bold text-ink"
            >
              {t('publicPages.privacy.privacyHeading')}
            </h2>
          </div>

          <div className="mt-6 grid gap-6 md:grid-cols-2">
            {privacyPoints.map((point) => (
              <article
                key={point.id}
                className="rounded-xl border border-border-subtle bg-subtle/60 p-5"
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

          <div className="mt-8 flex flex-wrap items-center gap-4 border-t border-border-subtle pt-6">
            <Link to={accountDestination} className="landing-primary">
              {status === 'authenticated'
                ? t('nav.dashboard')
                : t('landing.start')}
              <ArrowRightIcon
                size={19}
                className={isRTL ? 'rotate-180' : ''}
              />
            </Link>
            <Link to="/practice" className="landing-text-link">
              {t('guest.tryAsGuest')}
            </Link>
            <Link to="/about" className="landing-text-link">
              {t('nav.about')}
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
