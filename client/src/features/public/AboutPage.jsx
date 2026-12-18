/**
 * Public About Us page explaining TypeFlow's mission, accuracy-first learning
 * philosophy, and separation between deterministic courses and adaptive practice.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { useAuth } from '../../hooks/useAuth.js';
import { PublicFooter } from '../../components/layout/PublicFooter.jsx';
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
    <div className="tf-public-surface tf-page-enter flex min-h-full flex-col bg-page text-ink">
      <section
        className="mx-auto w-full max-w-[var(--content-max)] flex-1 px-4 py-12 sm:px-6 lg:py-16 xl:px-8"
        aria-labelledby="about-page-title"
      >
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface px-4 py-1.5 text-xs font-bold tracking-wide text-learning-strong shadow-card">
            <span className="landing-pill-dot tf-beacon-dot" aria-hidden="true" />
            {t('publicPages.about.eyebrow')}
          </span>
          <h1
            id="about-page-title"
            className="mt-5 font-display rtl:font-arabic text-3xl font-extrabold tracking-[-0.025em] text-ink sm:text-5xl sm:leading-[1.1]"
          >
            {t('publicPages.about.title')}
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
            {t('publicPages.about.lead')}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Link to={accountDestination} className="landing-primary tf-btn-shine tf-pressable">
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
              <ArrowRightIcon
                size={18}
                className={isRTL ? 'rotate-180' : ''}
              />
            </Link>
          </div>
        </div>

        <div className="mt-14 grid gap-6 md:grid-cols-2">
          {pillars.map((pillar, index) => {
            const Icon = pillar.icon;
            return (
              <article
                key={pillar.id}
                style={{ '--tf-stagger-index': index }}
                className="tf-card-interactive tf-stagger-item flex flex-col gap-3.5 rounded-card border border-border-subtle bg-surface p-6 sm:p-7"
              >
                <div className="flex size-11 items-center justify-center rounded-xl bg-learning-soft text-learning-strong">
                  <Icon size={22} />
                </div>
                <h2 className="font-display rtl:font-arabic text-xl font-bold tracking-tight text-ink">
                  {pillar.title}
                </h2>
                <p className="text-sm leading-relaxed text-muted sm:text-[15px]">
                  {pillar.body}
                </p>
              </article>
            );
          })}
        </div>

        <section
          aria-labelledby="about-who-title"
          className="mt-12 rounded-card border border-border-subtle bg-surface p-6 sm:p-9"
        >
          <h2
            id="about-who-title"
            className="font-display rtl:font-arabic text-2xl font-extrabold tracking-tight text-ink"
          >
            {t('publicPages.about.storyTitle')}
          </h2>
          <p className="mt-3.5 max-w-3xl text-sm leading-relaxed text-muted sm:text-base">
            {t('publicPages.about.storyBody')}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-6 border-t border-border-subtle pt-5">
            <Link to="/privacy" className="landing-text-link">
              {t('publicPages.about.readHowItWorks')}
            </Link>
            <Link to="/" className="landing-text-link">
              {t('guest.backHome')}
            </Link>
          </div>
        </section>
      </section>

      <PublicFooter />
    </div>
  );
}
