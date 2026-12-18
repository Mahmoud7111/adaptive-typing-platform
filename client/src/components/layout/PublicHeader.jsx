/**
 * Shared public navigation header used across the landing page, About Us,
 * Privacy & How It Works, and guest/auth recovery screens.
 *
 * Uses a frosted translucent dark-navy bar with reduced-transparency fallback,
 * clear active-page wayfinding, and a keyboard-accessible mobile drawer.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { AppearanceSelector } from '../controls/AppearanceSelector.jsx';
import { LanguageSelector } from '../controls/LanguageSelector.jsx';
import { Dialog } from '../ui/Dialog.jsx';
import { MenuIcon, XIcon } from '../ui/Icons.jsx';
import { BrandLogo } from '../ui/BrandLogo.jsx';
import { useAuth } from '../../hooks/useAuth.js';

/**
 * Render the public top navigation bar and synchronized mobile menu drawer.
 *
 * @param {object} props Component properties.
 * @param {string} props.activeTab Currently active public view identifier.
 * @param {(view: string) => void} props.onNavigate View navigation callback.
 * @returns {import('react').ReactElement} Public header and mobile dialog.
 */
export function PublicHeader({ activeTab, onNavigate }) {
  const { t } = useTranslation();
  const { status, user, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const previousTab = useRef(activeTab);

  useEffect(() => {
    if (previousTab.current !== activeTab) {
      document.getElementById('main-content')?.focus({ preventScroll: true });
      previousTab.current = activeTab;
    }
  }, [activeTab]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => {
      if (desktop.matches) {
        setMenuOpen(false);
      }
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  /** Close the mobile drawer before invoking the route owner's navigation callback. */
  function navigate(view) {
    setMenuOpen(false);
    onNavigate(view);
  }

  const destinations = [
    { id: 'landing', label: t('nav.home') },
    { id: 'guestPractice', label: t('nav.guestPractice') },
    { id: 'about', label: t('nav.about') },
    { id: 'privacy', label: t('nav.privacy') },
  ];

  /**
   * Render navigation destinations with surface-appropriate contrast so the
   * dark-navy desktop bar and light/dark mobile drawer stay legible.
   *
   * @param {'header' | 'drawer'} surface Rendering surface context.
   * @returns {import('react').ReactElement[]} Navigation buttons.
   */
  function renderLinks(surface = 'header') {
    const isHeader = surface === 'header';
    return destinations.map((item) => {
      const isActive = activeTab === item.id;
      const surfaceClasses = isHeader
        ? isActive
          ? 'bg-on-inverse/15 font-bold text-on-inverse'
          : 'font-medium text-on-inverse/80 hover:bg-on-inverse/10 hover:text-on-inverse'
        : isActive
          ? 'bg-learning-soft font-bold text-learning-strong'
          : 'font-medium text-muted hover:bg-subtle hover:text-ink';
      return (
        <button
          key={item.id}
          type="button"
          aria-current={isActive ? 'page' : undefined}
          onClick={() => navigate(item.id)}
          className={`tf-pressable min-h-11 rounded-control px-3.5 py-2 text-start text-sm ${surfaceClasses}`}
        >
          {item.label}
        </button>
      );
    });
  }

  return (
    <>
      <a href="#main-content" className="skip-link">
        {t('navigation.skipToContent')}
      </a>
      <header className="site-header public-site-header sticky top-0 z-50 flex min-h-16 flex-nowrap items-center justify-between border-b px-4 py-2 lg:min-h-[var(--header-height)] lg:gap-2 lg:px-6 xl:px-8">
        <div className="flex min-w-0 items-center gap-3 lg:gap-7">
          <Link
            to="/"
            aria-label={t('navigation.homeLabel')}
            className="flex min-h-11 items-center gap-2 rounded-control text-on-inverse"
          >
            <BrandLogo />
          </Link>
          <nav
            aria-label={t('navigation.public')}
            className="hidden items-center gap-1.5 lg:flex"
          >
            {renderLinks('header')}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2 lg:hidden">
          {status === 'authenticated' ? (
            <button
              type="button"
              onClick={() => navigate(user?.role === 'admin' ? 'admin' : 'dashboard')}
              className="tf-pressable min-h-11 rounded-control bg-action-primary px-3.5 py-2 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover"
            >
              {t('nav.dashboard')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('register')}
              className="tf-pressable min-h-11 rounded-control bg-action-primary px-3.5 py-2 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover"
            >
              {t('nav.register')}
            </button>
          )}
          <button
            type="button"
            className="tf-pressable flex size-11 items-center justify-center rounded-control text-on-inverse hover:bg-on-inverse/10"
            aria-label={t('nav.openMenu')}
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen(true)}
          >
            <MenuIcon size={24} />
          </button>
        </div>

        <div className="hidden items-center gap-3 lg:flex">
          <div className="flex items-center gap-2 text-sm font-semibold text-on-inverse/90">
            <span>{t('preferences.language')}</span>
            <LanguageSelector compact />
          </div>
          <div className="flex items-center gap-2 text-sm font-semibold text-on-inverse/90">
            <span>{t('preferences.appearance')}</span>
            <AppearanceSelector compact />
          </div>
          {status === 'authenticated' ? (
            <>
              <button
                type="button"
                onClick={() => navigate(user?.role === 'admin' ? 'admin' : 'dashboard')}
                className="tf-pressable min-h-11 rounded-control bg-action-primary px-4 py-2 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover"
              >
                {t('nav.dashboard')}
              </button>
              <button
                type="button"
                onClick={() => signOut()}
                className="public-header-link tf-pressable min-h-11 rounded-control px-3 py-2 text-sm font-bold"
              >
                {t('nav.logout')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate('login')}
                className="public-header-link tf-pressable min-h-11 rounded-control px-3.5 py-2 text-sm font-bold"
              >
                {t('nav.login')}
              </button>
              <button
                type="button"
                onClick={() => navigate('register')}
                className="tf-pressable min-h-11 rounded-control bg-action-primary px-4 py-2 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover"
              >
                {t('nav.register')}
              </button>
            </>
          )}
        </div>
      </header>

      <Dialog
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        id={menuId}
        label={t('navigation.public')}
        className="m-0 me-auto h-dvh w-[min(20rem,90vw)] p-5"
      >
        <div className="mb-5 flex items-center justify-between gap-3">
          <BrandLogo compact />
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label={t('common.close')}
            className="tf-pressable flex size-11 shrink-0 items-center justify-center rounded-control text-ink hover:bg-subtle"
          >
            <XIcon />
          </button>
        </div>
        <nav aria-label={t('navigation.public')} className="flex flex-col gap-1.5">
          {renderLinks('drawer')}
          <div className="my-2 border-t border-border-subtle" />
          {status === 'authenticated' ? (
            <>
              <button
                type="button"
                onClick={() => navigate(user?.role === 'admin' ? 'admin' : 'dashboard')}
                className="tf-pressable min-h-11 rounded-control bg-action-primary px-3.5 py-2 text-start text-sm font-bold text-action-foreground hover:bg-action-hover"
              >
                {t('nav.dashboard')}
              </button>
              <button
                type="button"
                onClick={() => signOut()}
                className="tf-pressable min-h-11 rounded-control px-3.5 py-2 text-start text-sm font-bold text-ink hover:bg-subtle"
              >
                {t('nav.logout')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate('login')}
                className="tf-pressable min-h-11 rounded-control px-3.5 py-2 text-start text-sm font-bold text-ink hover:bg-subtle"
              >
                {t('nav.login')}
              </button>
              <button
                type="button"
                onClick={() => navigate('register')}
                className="tf-pressable min-h-11 rounded-control bg-action-primary px-3.5 py-2 text-start text-sm font-bold text-action-foreground hover:bg-action-hover"
              >
                {t('nav.register')}
              </button>
            </>
          )}
        </nav>
        <div className="mt-5 grid gap-3 border-t border-border-subtle pt-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold text-ink">
              {t('preferences.language')}
            </span>
            <LanguageSelector compact />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold text-ink">
              {t('preferences.appearance')}
            </span>
            <AppearanceSelector compact />
          </div>
        </div>
      </Dialog>
    </>
  );
}
