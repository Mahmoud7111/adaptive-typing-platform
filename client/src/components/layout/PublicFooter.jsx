/**
 * Compact, semantic footer shared across standalone public reference pages
 * (About Us, Privacy & How It Works) so visitors always have clear wayfinding
 * back to Home, Guest Practice, and account pages without duplicating the full
 * landing page footer.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { useAuth } from '../../hooks/useAuth.js';
import { BrandLogo } from '../ui/BrandLogo.jsx';

/**
 * Render the compact public page footer.
 *
 * @returns {import('react').ReactElement} Footer landmark.
 */
export function PublicFooter() {
  const { t } = useTranslation();
  const { status, user } = useAuth();
  const accountDestination = status === 'authenticated'
    ? user?.role === 'admin'
      ? '/admin'
      : '/dashboard'
    : '/login';

  return (
    <footer className="mt-12 border-t border-border-subtle bg-surface text-ink">
      <div className="mx-auto flex w-full max-w-[var(--content-max)] flex-col gap-6 px-4 py-8 sm:px-6 lg:flex-row lg:items-center lg:justify-between xl:px-8">
        <div className="flex flex-col gap-2">
          <Link
            to="/"
            aria-label={t('navigation.homeLabel')}
            className="inline-flex w-fit items-center rounded-control"
          >
            <BrandLogo compact />
          </Link>
          <p className="text-xs text-muted">
            © {new Date().getFullYear()} TypeFlow · {t('landing.footerNote')}
          </p>
        </div>

        <nav
          aria-label={t('landing.exploreTitle')}
          className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold"
        >
          <Link to="/" className="min-h-11 inline-flex items-center text-action-link hover:underline underline-offset-4">
            {t('nav.home')}
          </Link>
          <Link to="/practice" className="min-h-11 inline-flex items-center text-action-link hover:underline underline-offset-4">
            {t('nav.guestPractice')}
          </Link>
          <Link to="/about" className="min-h-11 inline-flex items-center text-action-link hover:underline underline-offset-4">
            {t('nav.about')}
          </Link>
          <Link to="/privacy" className="min-h-11 inline-flex items-center text-action-link hover:underline underline-offset-4">
            {t('nav.privacy')}
          </Link>
          <Link to={accountDestination} className="min-h-11 inline-flex items-center text-action-link hover:underline underline-offset-4">
            {status === 'authenticated' ? t('nav.dashboard') : t('auth.loginAction')}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
