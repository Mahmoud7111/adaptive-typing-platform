// Public navigation uses the same destinations on desktop and in the mobile dialog.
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

/** Preserve FE-01 view callbacks while providing a keyboard-accessible mobile menu. */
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

  /** Close before invoking the page owner's navigation callback. */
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

  /** Keep phone and desktop destinations and selected-page semantics identical. */
  function renderLinks() {
    return destinations.map(item => (
      <button
        key={item.id}
        type="button"
        aria-current={activeTab === item.id ? 'page' : undefined}
        onClick={() => navigate(item.id)}
        className={`min-h-11 rounded-control px-3 py-2 text-start text-sm hover:bg-subtle ${activeTab === item.id ? 'font-bold text-action-link' : 'font-medium text-muted'}`}
      >
        {item.label}
      </button>
    ));
  }

  return (
    <>
      <a href="#main-content" className="skip-link">{t('navigation.skipToContent')}</a>
      <header className="site-header public-site-header sticky top-0 z-50 flex min-h-16 flex-nowrap items-center justify-between border-b border-border-subtle bg-surface/90 px-4 py-2 backdrop-blur-xl lg:min-h-[var(--header-height)] lg:gap-2 lg:px-6 xl:px-8">
        <div className="flex min-w-0 items-center gap-3 lg:gap-6">
          <Link to="/" aria-label={t('navigation.homeLabel')} className="flex min-h-11 items-center gap-2 rounded-control text-ink">
            <BrandLogo />
          </Link>
          <nav aria-label={t('navigation.public')} className="hidden items-center gap-2 lg:flex">{renderLinks()}</nav>
        </div>
        <div className="flex shrink-0 items-center gap-2 lg:hidden">
          {status === 'authenticated' ? (
            <button type="button" onClick={() => navigate(user?.role === 'admin' ? 'admin' : 'dashboard')} className="min-h-11 rounded-full bg-action-primary px-3 py-2 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover">{t('nav.dashboard')}</button>
          ) : (
            <button type="button" onClick={() => navigate('register')} className="min-h-11 rounded-full bg-action-primary px-3 py-2 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover">{t('nav.register')}</button>
          )}
          <button type="button" className="flex size-11 items-center justify-center rounded-control text-on-inverse hover:bg-on-inverse/10" aria-label={t('nav.openMenu')} aria-expanded={menuOpen} aria-controls={menuId} onClick={() => setMenuOpen(true)}>
            <MenuIcon size={24} />
          </button>
        </div>
        <div className="hidden items-center gap-3 lg:flex">
          <div className="flex items-center gap-2 text-sm font-bold text-on-inverse">
            <span>{t('preferences.language')}</span>
            <LanguageSelector compact />
          </div>
          <div className="flex items-center gap-2 text-sm font-bold text-on-inverse">
            <span>{t('preferences.appearance')}</span>
            <AppearanceSelector compact />
          </div>
          {status === 'authenticated' ? (
            <>
              <button type="button" onClick={() => navigate(user?.role === 'admin' ? 'admin' : 'dashboard')} className="min-h-11 rounded-full bg-action-primary px-4 py-2 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover">{t('nav.dashboard')}</button>
              <button type="button" onClick={() => signOut()} className="public-header-link min-h-11 rounded-control px-3 py-2 text-sm font-bold hover:bg-subtle">{t('nav.logout')}</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => navigate('login')} className="public-header-link min-h-11 rounded-control px-3 py-2 text-sm font-bold hover:bg-subtle">{t('nav.login')}</button>
              <button type="button" onClick={() => navigate('register')} className="min-h-11 rounded-full bg-action-primary px-4 py-2 text-sm font-bold text-action-foreground shadow-primary hover:bg-action-hover">{t('nav.register')}</button>
            </>
          )}
        </div>
      </header>
      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} id={menuId} label={t('navigation.public')} className="m-0 me-auto h-dvh w-[min(20rem,90vw)] p-4">
        <div className="mb-5 flex items-center justify-between gap-3">
          <span className="font-display text-lg font-bold">{t('navigation.public')}</span>
          <button type="button" onClick={() => setMenuOpen(false)} aria-label={t('common.close')} className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-subtle"><XIcon /></button>
        </div>
        <nav aria-label={t('navigation.public')} className="flex flex-col gap-2">
          {renderLinks()}
          {status === 'authenticated' ? (
            <>
              <button type="button" onClick={() => navigate(user?.role === 'admin' ? 'admin' : 'dashboard')} className="min-h-11 rounded-control px-3 py-2 text-start font-bold hover:bg-subtle">{t('nav.dashboard')}</button>
              <button type="button" onClick={() => signOut()} className="public-header-link min-h-11 rounded-control px-3 py-2 text-start font-bold hover:bg-subtle">{t('nav.logout')}</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => navigate('login')} className="public-header-link min-h-11 rounded-control px-3 py-2 text-start font-bold hover:bg-subtle">{t('nav.login')}</button>
              <button type="button" onClick={() => navigate('register')} className="min-h-11 rounded-control bg-action-primary px-3 py-2 text-start font-bold text-action-foreground hover:bg-action-hover">{t('nav.register')}</button>
            </>
          )}
        </nav>
        <div className="mt-5 grid gap-3 border-t border-border-subtle pt-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold">{t('preferences.language')}</span>
            <LanguageSelector compact />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold">{t('preferences.appearance')}</span>
            <AppearanceSelector compact />
          </div>
        </div>
      </Dialog>
    </>
  );
}
