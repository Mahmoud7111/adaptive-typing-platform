/**
 * Shared public navigation header used across the landing page, About Us,
 * Privacy & How It Works, and guest/auth recovery screens.
 *
 * Implements the Figma navy opening bar (node 6:2) with interactive "How it works"
 * (node 142:1452) and "Courses" (node 142:1957) wide paper mega-menus on desktop,
 * while preserving direct public page links and the accessible mobile drawer.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { AppearanceSelector } from '../controls/AppearanceSelector.jsx';
import { LanguageSelector } from '../controls/LanguageSelector.jsx';
import { Dialog } from '../ui/Dialog.jsx';
import {
  ChevronDownIcon,
  KeyboardIcon,
  MenuIcon,
  TrendingUpIcon,
  BookOpenIcon,
  XIcon,
} from '../ui/Icons.jsx';
import { BrandLogo } from '../ui/BrandLogo.jsx';
import { useAuth } from '../../hooks/useAuth.js';

/**
 * Render the public top navigation bar, wide desktop mega-menus, and mobile drawer.
 *
 * @param {object} props Component properties.
 * @param {string} props.activeTab Currently active public view identifier.
 * @param {(view: string) => void} props.onNavigate View navigation callback.
 * @returns {import('react').ReactElement} Public header and mobile dialog.
 */
export function PublicHeader({ activeTab, onNavigate }) {
  const { t, isRTL } = useTranslation();
  const { status, user, signOut } = useAuth();
  const location = useLocation();
  const routerNavigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [openMega, setOpenMega] = useState(null);

  const menuId = useId();
  const megaPanelId = useId();
  const previousTab = useRef(activeTab);
  const headerRef = useRef(null);
  const howTriggerRef = useRef(null);
  const coursesTriggerRef = useRef(null);
  const hoverCloseTimerRef = useRef(null);

  useEffect(() => {
    if (previousTab.current !== activeTab) {
      document.getElementById('main-content')?.focus({ preventScroll: true });
      previousTab.current = activeTab;
    }
  }, [activeTab]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const handleBreakpoint = () => {
      if (desktop.matches) {
        setMenuOpen(false);
      } else {
        setOpenMega(null);
      }
    };
    desktop.addEventListener('change', handleBreakpoint);
    return () => desktop.removeEventListener('change', handleBreakpoint);
  }, []);

  // Close any open mega-menu when clicking outside the header or pressing Escape.
  useEffect(() => {
    if (!openMega) {
      return undefined;
    }

    const handlePointerDown = (event) => {
      if (headerRef.current && !headerRef.current.contains(event.target)) {
        setOpenMega(null);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        const triggerToFocus =
          openMega === 'how' ? howTriggerRef.current : coursesTriggerRef.current;
        setOpenMega(null);
        triggerToFocus?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMega]);

  useEffect(() => {
    return () => {
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current);
      }
    };
  }, []);

  /** Cancel a scheduled pointer-leave close so diagonal movement into the panel stays open. */
  function cancelScheduledMegaClose() {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }

  /** Schedule mega-menu dismissal after pointer leaves both trigger and panel. */
  function scheduleMegaClose() {
    cancelScheduledMegaClose();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setOpenMega(null);
    }, 130);
  }

  /** Open a mega-menu on hover only for fine pointers so touch devices use explicit tap. */
  function handleMegaHover(kind) {
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches) {
      return;
    }
    cancelScheduledMegaClose();
    setOpenMega(kind);
  }

  /** Close overlays before invoking the route owner's navigation callback. */
  function navigate(view) {
    setMenuOpen(false);
    setOpenMega(null);
    onNavigate(view);
  }

  /**
   * Jump to a section anchor on the landing page, navigating to `/` first when
   * triggered from another public page such as `/about` or `/privacy`.
   *
   * @param {string} sectionId Target element ID on the landing page.
   */
  function navigateToLandingSection(sectionId) {
    setMenuOpen(false);
    setOpenMega(null);
    if (location.pathname === '/') {
      const section = document.getElementById(sectionId);
      if (section) {
        section.scrollIntoView({ behavior: 'smooth' });
        section.focus({ preventScroll: true });
      }
      return;
    }
    routerNavigate(`/#${sectionId}`);
  }

  const drawerDestinations = [
    { id: 'landing', label: t('nav.home') },
    { id: 'guestPractice', label: t('nav.guestPractice') },
    { id: 'about', label: t('nav.about') },
    { id: 'privacy', label: t('nav.privacy') },
  ];

  const headerPageDestinations = [
    { id: 'guestPractice', label: t('nav.guestPractice') },
    { id: 'about', label: t('nav.about') },
    { id: 'privacy', label: t('nav.privacy') },
  ];

  /**
   * Render navigation destinations with surface-appropriate contrast for either
   * the dark-navy desktop bar or the light/dark mobile drawer.
   *
   * @param {'header' | 'drawer'} surface Rendering surface context.
   * @returns {import('react').ReactElement[]} Navigation buttons.
   */
  function renderLinks(surface = 'header') {
    const isHeader = surface === 'header';
    const list = isHeader ? headerPageDestinations : drawerDestinations;

    return list.map((item) => {
      const isActive = activeTab === item.id;
      const surfaceClasses = isHeader
        ? isActive
          ? 'bg-on-inverse/15 font-bold text-on-inverse'
          : 'font-semibold text-on-inverse/85 hover:bg-on-inverse/10 hover:text-on-inverse'
        : isActive
          ? 'bg-learning-soft font-bold text-learning-strong'
          : 'font-medium text-muted hover:bg-subtle hover:text-ink';

      return (
        <button
          key={item.id}
          type="button"
          aria-current={isActive ? 'page' : undefined}
          onClick={() => navigate(item.id)}
          className={`tf-pressable min-h-11 rounded-control px-2 py-2 text-start text-[13px] whitespace-nowrap xl:px-2.5 xl:text-sm ${surfaceClasses}`}
        >
          {item.label}
        </button>
      );
    });
  }

  const megaContent =
    openMega === 'how'
      ? {
          intro: t('publicMenu.howIntro'),
          featuredLabel: t('publicMenu.howFeatured'),
          onFeatured: () => navigateToLandingSection('how-it-works'),
          items: [
            {
              key: 'level',
              icon: <TrendingUpIcon size={20} />,
              title: t('publicMenu.howItem1Title'),
              description: t('publicMenu.howItem1Desc'),
              onClick: () =>
                navigate(
                  status === 'authenticated'
                    ? user?.role === 'admin'
                      ? 'admin'
                      : 'dashboard'
                    : 'register',
                ),
            },
            {
              key: 'course',
              icon: <BookOpenIcon size={20} />,
              title: t('publicMenu.howItem2Title'),
              description: t('publicMenu.howItem2Desc'),
              onClick: () => navigateToLandingSection('course-preview'),
            },
            {
              key: 'adapts',
              icon: <KeyboardIcon size={20} />,
              title: t('publicMenu.howItem3Title'),
              description: t('publicMenu.howItem3Desc'),
              onClick: () => navigateToLandingSection('how-it-works'),
            },
          ],
        }
      : openMega === 'courses'
        ? {
            intro: t('publicMenu.coursesIntro'),
            featuredLabel: t('publicMenu.coursesFeatured'),
            onFeatured: () => navigateToLandingSection('course-preview'),
            items: [
              {
                key: 'foundations',
                icon: <BookOpenIcon size={20} />,
                title: t('publicMenu.coursesItem1Title'),
                description: t('publicMenu.coursesItem1Desc'),
                onClick: () => navigateToLandingSection('course-preview'),
              },
              {
                key: 'starting',
                icon: <TrendingUpIcon size={20} />,
                title: t('publicMenu.coursesItem2Title'),
                description: t('publicMenu.coursesItem2Desc'),
                onClick: () =>
                  navigate(
                    status === 'authenticated'
                      ? user?.role === 'admin'
                        ? 'admin'
                        : 'dashboard'
                      : 'register',
                  ),
              },
              {
                key: 'drill',
                icon: <KeyboardIcon size={20} />,
                title: t('publicMenu.coursesItem3Title'),
                description: t('publicMenu.coursesItem3Desc'),
                onClick: () => navigate('guestPractice'),
              },
            ],
          }
        : null;

  return (
    <>
      <a href="#main-content" className="skip-link">
        {t('navigation.skipToContent')}
      </a>
      <header
        ref={headerRef}
        onMouseLeave={openMega ? scheduleMegaClose : undefined}
        className="site-header public-site-header sticky top-0 z-50 border-b"
      >
        <div className="mx-auto flex min-h-16 w-full max-w-[1440px] flex-nowrap items-center justify-between gap-2 px-4 py-2 lg:min-h-[var(--header-height)] lg:gap-2 lg:px-4 xl:gap-4 xl:px-8">
          <div className="flex min-w-0 items-center gap-2 xl:gap-4">
            <Link
              to="/"
              aria-label={t('navigation.homeLabel')}
              onClick={() => setOpenMega(null)}
              className="flex min-h-11 shrink-0 items-center gap-2 rounded-control text-on-inverse"
            >
              <BrandLogo />
            </Link>
            <nav
              aria-label={t('navigation.public')}
              className="hidden items-center gap-0.5 lg:flex xl:gap-1"
            >
              <button
                ref={howTriggerRef}
                type="button"
                aria-expanded={openMega === 'how'}
                aria-controls={openMega === 'how' ? megaPanelId : undefined}
                onMouseEnter={() => handleMegaHover('how')}
                onClick={() =>
                  setOpenMega((current) => (current === 'how' ? null : 'how'))
                }
                className={`public-header-link tf-pressable inline-flex min-h-11 items-center gap-1 rounded-control px-2 py-2 text-[13px] font-bold whitespace-nowrap xl:px-2.5 xl:text-sm ${
                  openMega === 'how' ? 'bg-on-inverse/15' : ''
                }`}
              >
                <span>{t('nav.howItWorksMenu')}</span>
                <ChevronDownIcon
                  size={15}
                  className={`transition-transform duration-150 ${
                    openMega === 'how' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <button
                ref={coursesTriggerRef}
                type="button"
                aria-expanded={openMega === 'courses'}
                aria-controls={openMega === 'courses' ? megaPanelId : undefined}
                onMouseEnter={() => handleMegaHover('courses')}
                onClick={() =>
                  setOpenMega((current) =>
                    current === 'courses' ? null : 'courses',
                  )
                }
                className={`public-header-link tf-pressable inline-flex min-h-11 items-center gap-1 rounded-control px-2 py-2 text-[13px] font-bold whitespace-nowrap xl:px-2.5 xl:text-sm ${
                  openMega === 'courses' ? 'bg-on-inverse/15' : ''
                }`}
              >
                <span>{t('nav.coursesMenu')}</span>
                <ChevronDownIcon
                  size={15}
                  className={`transition-transform duration-150 ${
                    openMega === 'courses' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {renderLinks('header')}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2 lg:hidden">
            {status === 'authenticated' ? (
              <button
                type="button"
                onClick={() =>
                  navigate(user?.role === 'admin' ? 'admin' : 'dashboard')
                }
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
              aria-controls={menuOpen ? menuId : undefined}
              onClick={() => setMenuOpen(true)}
            >
              <MenuIcon size={24} />
            </button>
          </div>

          <div className="hidden shrink-0 items-center gap-2.5 xl:gap-3.5 lg:flex">
            <div className="flex items-center gap-1.5 text-sm font-normal text-on-inverse/90">
              <span className="hidden xl:inline">{t('preferences.appearance')}</span>
              <AppearanceSelector compact />
            </div>
            <div className="flex items-center gap-1.5 text-sm font-normal text-on-inverse/90">
              <span className="hidden xl:inline">{t('preferences.language')}</span>
              <LanguageSelector compact />
            </div>
            {status === 'authenticated' ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    navigate(user?.role === 'admin' ? 'admin' : 'dashboard')
                  }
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
                  className="tf-pressable min-h-11 rounded-control border border-border-control/50 bg-surface px-4 py-2 text-sm font-bold text-ink hover:bg-subtle"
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
        </div>

        {megaContent && (
          <div
            id={megaPanelId}
            onMouseEnter={cancelScheduledMegaClose}
            onMouseLeave={scheduleMegaClose}
            className="tf-menu-panel absolute inset-x-0 top-full z-50 mx-auto hidden w-[min(1200px,calc(100vw-32px))] rounded-card border border-border-subtle bg-surface p-6 text-ink shadow-popover lg:block"
          >
            <div className="grid grid-cols-[270px_1px_minmax(0,1fr)] items-stretch gap-7">
              <div className="flex flex-col justify-between gap-5">
                <p className="m-0 font-editorial text-[30px] leading-[1.18] tracking-[-0.02em] text-ink">
                  {megaContent.intro}
                </p>
                <button
                  type="button"
                  onClick={megaContent.onFeatured}
                  className="tf-pressable inline-flex h-12 w-fit items-center gap-2 rounded-control border border-border-control bg-surface px-4 text-sm font-bold text-ink hover:border-learning-accent hover:bg-subtle"
                >
                  <span>{megaContent.featuredLabel}</span>
                  <span aria-hidden="true">{isRTL ? '←' : '→'}</span>
                </button>
              </div>

              <div className="bg-border-subtle" aria-hidden="true" />

              <div className="grid grid-cols-3 gap-4">
                {megaContent.items.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.onClick}
                    className="tf-pressable flex flex-col items-start gap-3 rounded-control border border-transparent p-3.5 text-start transition-colors hover:border-border-subtle hover:bg-page"
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-12 items-center justify-center rounded-control border border-border-subtle bg-learning-soft text-learning-strong"
                    >
                      {item.icon}
                    </span>
                    <span className="text-base font-bold leading-snug text-ink">
                      {item.title}
                    </span>
                    <span className="text-sm leading-relaxed text-muted">
                      {item.description}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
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
        <nav
          aria-label={t('navigation.public')}
          className="flex flex-col gap-1.5"
        >
          {renderLinks('drawer')}
          <div className="my-2 border-t border-border-subtle" />
          {status === 'authenticated' ? (
            <>
              <button
                type="button"
                onClick={() =>
                  navigate(user?.role === 'admin' ? 'admin' : 'dashboard')
                }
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
