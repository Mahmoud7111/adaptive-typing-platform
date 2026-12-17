/**
 * Public About Us page explaining TypeFlow's mission, accuracy-first learning
 * philosophy, and separation between deterministic courses and adaptive practice.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { useAuth } from '../../hooks/useAuth.js';
import {
  ArrowRightIcon,
  BookOpenIcon,
  KeyboardIcon,
  ShieldIcon,
  TrendingUpIcon,
} from '../../components/ui/Icons.jsx';

/**
 * Render the public About Us page using semantic design tokens so Light/Dark
 * themes and EN/AR RTL/LTR layouts remain consistent with the landing page.
 */
export function AboutPage() {
  const { t, isRTL } = useTranslation();
  const { status, user } = useAuth();
  const accountDestination = status === 'authenticated'
    ? user?.role === 'admin'
      ? '/admin'
      : '/dashboard'
    : '/register';

  const pillars = [
    {
      id: 'adaptive',
      icon: TrendingUpIcon,
      title: t('publicPages.about.pillarAdaptiveTitle'),
      body: t('publicPages.about.pillarAdaptiveBody'),
    },
    {
      id: 'courses',
      icon: BookOpenIcon,
      title: t('publicPages.about.pillarCoursesTitle'),
      body: t('publicPages.about.pillarCoursesBody'),
    },
    {
      id: 'keyboard',
      icon: KeyboardIcon,
      title: t('publicPages.about.pillarKeyboardTitle'),
      body: t('publicPages.about.pillarKeyboardBody'),
    },
    {
      id: 'privacy',
      icon: ShieldIcon,
      title: t('publicPages.about.pillarPrivacyTitle'),
      body: t('publicPages.about.pillarPrivacyBody'),
    },
  ];

  return (
    <div className="bg-page text-ink">
      <section
        className="mx-auto w-full max-w-[var(--content-max)] px-4 py-12 sm:px-6 lg:py-16 xl:px-8"
        aria-labelledby="about-page-title"
      >
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center rounded-full border border-border-subtle bg-surface px-3.5 py-1.5 text-xs font-bold tracking-wide text-action-link">
            {t('publicPages.about.eyebrow')}
          </span>
          <h1
            id="about-page-title"
            className="mt-4 font-display rtl:font-arabic text-3xl font-bold tracking-tight text-ink sm:text-5xl"
          >
            {t('publicPages.about.title')}
          </h1>
          <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
            {t('publicPages.about.lead')}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Link to={accountDestination} className="landing-primary">
              {status === 'authenticated'
                ? t('nav.dashboard')
                : t('landing.start')}
              <ArrowRightIcon
                size={19}
                className={isRTL ? 'rotate-180' : ''}
              />
            </Link>
            <Link
              to="/practice"
              className="inline-flex min-h-13 items-center justify-center gap-2 rounded-[12px] border border-border-subtle bg-surface px-6 py-3 text-sm font-bold text-ink shadow-card transition-colors hover:bg-subtle"
            >
              {t('guest.tryAsGuest')}
            </Link>
          </div>
        </div>

        <div className="mt-14 grid gap-6 md:grid-cols-2">
          {pillars.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <article
                key={pillar.id}
                className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-6 shadow-card"
              >
                <div className="flex size-11 items-center justify-center rounded-xl bg-info-soft text-action-link">
                  <Icon size={22} />
                </div>
                <h2 className="font-display rtl:font-arabic text-xl font-bold text-ink">
                  {pillar.title}
                </h2>
                <p className="text-sm leading-relaxed text-muted">
                  {pillar.body}
                </p>
              </article>
            );
          })}
        </div>

        <section
          aria-labelledby="about-who-title"
          className="mt-12 rounded-card border border-border-subtle bg-surface p-6 shadow-card sm:p-8"
        >
          <h2
            id="about-who-title"
            className="font-display rtl:font-arabic text-2xl font-bold text-ink"
          >
            {t('publicPages.about.storyTitle')}
          </h2>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted sm:text-base">
            {t('publicPages.about.storyBody')}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <Link to="/privacy" className="landing-text-link">
              {t('publicPages.about.readHowItWorks')}
            </Link>
            <Link to="/" className="landing-text-link">
              {t('guest.backHome')}
            </Link>
          </div>
        </section>
      </section>
    </div>
  );
}
