// Responsive authenticated shell; route guards and the server remain the authority for access.
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "../../i18n/useTranslation.js";
import { AppearanceSelector } from "../controls/AppearanceSelector.jsx";
import { LanguageSelector } from "../controls/LanguageSelector.jsx";
import { RewardNotifications } from "../../features/gamification/components/RewardNotifications.jsx";
import { Dialog } from "../ui/Dialog.jsx";
import { BrandLogo } from "../ui/BrandLogo.jsx";
import {
  KeyboardIcon,
  TrophyIcon,
  MenuIcon,
  RotateCcwIcon,
  XIcon,
  LayoutGridIcon,
  BookOpenIcon,
  TrendingUpIcon,
  ShieldIcon,
} from "../ui/Icons.jsx";

/** Share destinations, account actions and preferences between sidebar and drawer. */
export function StudentShell({
  activeTab = "dashboard",
  onNavigate,
  onLogout,
  children,
  user = {},
}) {
  const { t, isRTL } = useTranslation();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const navigationId = useId();
  const previousTab = useRef(activeTab);
  const role = user.role?.toLowerCase();
  const displayName = user.name || user.email || t("common.account");
  const navigationLabel = t(
    role === "admin" ? "navigation.admin" : "navigation.student",
  );

  useEffect(() => {
    if (previousTab.current !== activeTab) {
      document.getElementById("main-content")?.focus({ preventScroll: true });
      previousTab.current = activeTab;
    }
  }, [activeTab]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) {
        setMobileDrawerOpen(false);
      }
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const studentNavItems = [
    { id: "dashboard", label: t("nav.dashboard"), icon: LayoutGridIcon },
    { id: "courses", label: t("nav.courses"), icon: BookOpenIcon },
    { id: "practice", label: t("nav.practice"), icon: KeyboardIcon },
    { id: "review", label: t("nav.review"), icon: RotateCcwIcon },
    { id: "progress", label: t("nav.progress"), icon: TrendingUpIcon },
    { id: "achievements", label: t("nav.achievements"), icon: TrophyIcon },
  ];
  const adminNavItems = [
    { id: "admin", label: t("adminNav.overview"), icon: LayoutGridIcon },
    { id: "admin-courses", label: t("adminNav.courses"), icon: BookOpenIcon },
    { id: "admin-users", label: t("adminNav.users"), icon: ShieldIcon },
    { id: "admin-audit", label: t("adminNav.audit"), icon: TrendingUpIcon },
  ];
  const visibleNavItems =
    role === "admin"
      ? adminNavItems
      : role === "student"
        ? studentNavItems
        : [];
  const activeNavItem =
    visibleNavItems.find((item) => item.id === activeTab) || null;
  const ActiveNavIcon = activeNavItem?.icon ?? null;

  const renderNav = () => (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {visibleNavItems.map((item, index) => {
        const isActive = activeTab === item.id;
        const showDivider =
          index > 0 &&
          ((role === "student" && item.id === "progress") ||
            (role === "admin" && item.id === "admin-settings"));
        return (
          <li
            key={item.id}
            className={
              showDivider
                ? "mt-2.5 border-t border-border-subtle pt-3"
                : undefined
            }
          >
            <button
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => {
                onNavigate(item.id);
                setMobileDrawerOpen(false);
              }}
              className={[
                "tf-nav-pill tf-pressable group flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-control border px-2.5 py-2 text-[14px] [font-family:inherit] transition-colors",
                isActive
                  ? "border-learning-accent/25 bg-learning-soft font-bold text-learning-strong shadow-xs"
                  : "border-transparent bg-transparent font-medium text-ink hover:bg-subtle/75",
                isRTL ? "text-right" : "text-left",
              ].join(" ")}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span
                  className={[
                    "flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors",
                    isActive
                      ? "bg-learning-accent text-learning-foreground shadow-xs"
                      : "bg-subtle/70 text-muted group-hover:bg-surface group-hover:text-ink",
                  ].join(" ")}
                >
                  <item.icon size={16} aria-hidden="true" />
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge ? (
                <span className="rounded-full bg-learning-accent px-2 py-0.5 text-[11px] font-bold text-learning-foreground">
                  {item.badge}
                </span>
              ) : isActive ? (
                <span
                  className="size-1.5 shrink-0 rounded-full bg-learning-accent"
                  aria-hidden="true"
                />
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex min-h-screen min-w-0 bg-surface lg:h-dvh lg:overflow-hidden">
      <a href="#main-content" className="skip-link">
        {t("navigation.skipToContent")}
      </a>
      {/* Desktop Sidebar (224px wide) — seamless chrome with no harsh grid seams */}
      <aside
        aria-label={navigationLabel}
        className="max-lg:hidden sticky top-0 z-40 flex h-dvh w-[var(--sidebar-width)] shrink-0 flex-col bg-surface"
      >
        {/* Brand */}
        <Link
          to="/"
          aria-label={t("navigation.homeLabel")}
          className="flex h-[var(--header-height)] items-center gap-2.5 bg-transparent px-5 text-start transition-opacity hover:opacity-90"
        >
          <BrandLogo />
        </Link>

        {/* Nav Links */}
        <nav
          aria-label={navigationLabel}
          className="flex-1 overflow-y-auto px-3 py-2"
        >
          {renderNav()}
        </nav>

        {/* User Mini Card */}
        <div className="m-3 flex flex-col gap-2.5 rounded-card border border-border-subtle bg-page/80 p-3">
          <button
            type="button"
            aria-label={`${t("nav.profile")}: ${displayName}`}
            className="flex min-h-11 min-w-0 w-full cursor-pointer items-center gap-2.5 rounded-control border-0 bg-transparent px-1 text-start transition-opacity hover:opacity-85"
            onClick={() => onNavigate("profile")}
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full border-2 border-learning-accent/40 bg-learning-soft text-[14px] font-extrabold text-learning-strong">
              {displayName.charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-bold text-ink">
                {displayName}
              </span>
              <span className="mt-0.5 inline-flex items-center rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold text-muted">
                {role === "admin"
                  ? t("common.administrator")
                  : `${t("common.level")} ${user.level ?? 1}`}
              </span>
            </span>
          </button>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="tf-pressable min-h-10 w-full cursor-pointer rounded-control border border-border-control bg-surface px-3 py-1.5 text-xs font-bold text-ink transition-colors hover:border-learning-accent hover:bg-learning-soft hover:text-learning-strong"
            >
              {t("nav.logout")}
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-h-0 flex-1 flex-col min-w-0 bg-surface">
        {/* Seamless Top Header */}
        <header className="site-header sticky top-0 z-30 flex min-h-[var(--header-height)] flex-wrap items-center justify-between gap-3 bg-surface/95 px-3 py-2 backdrop-blur-xl max-lg:border-b max-lg:border-border-subtle sm:flex-nowrap sm:px-6">
          {/* Mobile Menu Trigger + Desktop Active Context */}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              className="flex size-11 shrink-0 items-center justify-center rounded-control border border-border-subtle bg-page/60 text-ink hover:bg-subtle lg:hidden"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label={t("nav.openMenu")}
              aria-expanded={mobileDrawerOpen}
              aria-controls={navigationId}
            >
              <MenuIcon size={22} />
            </button>
            <Link
              to="/"
              aria-label={t("navigation.homeLabel")}
              className="min-w-0 lg:hidden"
            >
              <BrandLogo compact />
            </Link>
            {activeNavItem && ActiveNavIcon && (
              <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
                <span
                  className="font-mono text-xs font-medium tracking-wide text-muted uppercase"
                  dir="ltr"
                  lang="en"
                >
                  {role === "admin"
                    ? "TYPEFLOW  /  ADMIN CONSOLE"
                    : "TYPEFLOW  /  PRACTICE NOTEBOOK"}
                </span>
                <span className="text-border-subtle" aria-hidden="true">
                  ·
                </span>
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-learning-accent/25 bg-learning-soft text-learning-accent">
                  <ActiveNavIcon size={15} aria-hidden="true" />
                </span>
                <span className="truncate font-display text-sm font-bold text-ink">
                  {activeNavItem.label}
                </span>
              </div>
            )}
          </div>

          {/* Right Controls & Quick Profile */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate("profile")}
              className="tf-pressable hidden min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border-subtle bg-page/70 pe-3.5 ps-1.5 text-xs font-bold text-ink transition-colors hover:border-learning-accent hover:bg-learning-soft hover:text-learning-strong md:inline-flex"
            >
              <span className="flex size-7 items-center justify-center rounded-full bg-learning-soft text-xs font-extrabold text-learning-strong">
                {displayName.charAt(0).toUpperCase()}
              </span>
              <span className="max-w-32 truncate">{displayName}</span>
            </button>
            <div className="flex items-center gap-1.5 rounded-full border border-border-subtle bg-page/70 p-1">
              <LanguageSelector compact />
              <AppearanceSelector compact />
            </div>
          </div>
        </header>

        {/* Rounded Inset Workspace Canvas — stays pinned with its curved corner while content scrolls */}
        <div className="tf-workspace-canvas flex min-h-0 flex-1 flex-col min-w-0 bg-page lg:overflow-y-auto lg:rounded-ss-[24px] lg:border-s lg:border-t lg:border-border-subtle">
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto my-0 w-full min-w-0 max-w-[var(--content-max)] flex-1 px-4 py-6 sm:px-6 sm:py-8 xl:px-8 [&_h1]:tracking-[-0.035em] [&_h1]:leading-tight"
          >
            {role === "student" && <RewardNotifications />}
            <div key={activeTab} className="tf-page-enter">
              {children}
            </div>
          </main>
        </div>
      </div>
      <Dialog
        open={mobileDrawerOpen}
        onClose={() => setMobileDrawerOpen(false)}
        id={navigationId}
        label={navigationLabel}
        className="m-0 me-auto h-dvh w-[min(20rem,90vw)] p-4"
      >
        <div className="mb-4 flex items-center justify-between">
          <Link
            to="/"
            aria-label={t("navigation.homeLabel")}
            className="shrink-0"
          >
            <BrandLogo />
          </Link>
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label={t("common.close")}
            className="flex size-11 items-center justify-center rounded-full text-ink hover:bg-subtle"
          >
            <XIcon size={19} />
          </button>
        </div>
        <nav aria-label={navigationLabel}>{renderNav()}</nav>
        <div className="mt-5 flex flex-col gap-3 border-t border-border-subtle pt-4">
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              onNavigate("profile");
            }}
            className="min-h-11 rounded-control px-3 py-2 text-start font-bold hover:bg-subtle"
          >
            {t("nav.profile")}
          </button>
          {onLogout && (
            <button
              type="button"
              onClick={() => {
                setMobileDrawerOpen(false);
                onLogout();
              }}
              className="min-h-11 rounded-control px-3 py-2 text-start font-bold text-error-text hover:bg-error-soft"
            >
              {t("nav.logout")}
            </button>
          )}
        </div>
      </Dialog>
    </div>
  );
}
