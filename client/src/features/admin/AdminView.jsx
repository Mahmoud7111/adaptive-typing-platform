// Existing admin sections; shared navigation reflows without removing actions.
import { useState } from "react";
import { useTranslation } from "../../i18n/useTranslation.js";
import { useAdminPing } from "./hooks/useAdmin.js";
import { AdminCoursesPage } from "./courses/pages/AdminCoursesPage.jsx";
import { AnalyticsPanel } from "./components/AnalyticsPanel.jsx";
import { UserManagement } from "./components/UserManagement.jsx";
import { ContentManagement } from "./components/ContentManagement.jsx";
import { SettingsManagement } from "./components/SettingsManagement.jsx";

export function AdminView() {
  const { t } = useTranslation();
  const adminPing = useAdminPing();
  const [activeTab, setActiveTab] = useState("overview");

  return (
    <div className="max-w-270 my-0 mx-auto">
      <div className="mb-7 flex min-w-0 flex-col items-start justify-between gap-5 border-b border-border-subtle pb-6 xl:flex-row xl:items-end">
        <div>
          <h1 className="font-display rtl:font-arabic text-[32px] leading-[44px] font-bold max-md:text-[24px] max-md:leading-[32px] mb-1">
            Platform Administration
          </h1>
          <p className="text-[16px] leading-[26px] font-normal text-muted">
            Supervise learning health, adaptive settings, content generation,
            and accounts.
          </p>
          <div
            className="mt-3 flex flex-wrap items-center gap-2 text-xs"
            role={adminPing.isError ? "alert" : "status"}
          >
            <span
              className={`size-2 rounded-full ${adminPing.isSuccess ? "bg-success-accent" : adminPing.isError ? "bg-error-text" : "animate-pulse bg-warning-accent"}`}
              aria-hidden="true"
            />
            {adminPing.isPending
              ? "Checking server-side admin access…"
              : adminPing.isError
                ? "Could not confirm admin access with the server."
                : adminPing.data.message}
            {adminPing.isError && (
              <button
                type="button"
                onClick={() => adminPing.refetch()}
                className="font-bold underline"
              >
                Retry
              </button>
            )}
          </div>
        </div>

        {/* Tab Controls */}
        <nav aria-label={t('navigation.adminSections')} className="flex max-w-full flex-wrap gap-1.5 rounded-card border border-border-subtle bg-subtle/60 p-1.5">
          {[
            { id: "overview", label: t("adminNav.overview") },
            {
              id: "courses",
              label: t("adminNav.courses") || "Courses & Drafts",
            },
            { id: "users", label: t("adminNav.users") },
            { id: "content", label: t("adminNav.content") },
            { id: "settings", label: t("adminNav.settings") },
            { id: "moderation", label: t("adminNav.moderation") },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={activeTab === tab.id}
              className={[
                'min-h-11 cursor-pointer rounded-control border px-3.5 py-1.5 text-[13px] font-bold',
                activeTab === tab.id
                  ? 'border-action-primary bg-action-primary text-action-foreground shadow-xs'
                  : 'border-transparent bg-transparent text-ink hover:bg-surface/80',
              ].filter(Boolean).join(' ')}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {activeTab === "overview" && (
        <div className="flex flex-col gap-6">
          {/* Live analytics panel (GET /admin/analytics, BE-22) */}
          <div className="tf-panel relative overflow-hidden bg-surface border border-border-subtle rounded-card p-6 shadow-card">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-learning-accent via-learning-accent/50 to-transparent"
            />
            <h2 className="font-display rtl:font-arabic text-[20px] leading-[30px] font-bold mb-5">
              Platform Analytics
            </h2>
            <AnalyticsPanel />
          </div>
        </div>
      )}

      {activeTab === "courses" && <AdminCoursesPage />}

      {activeTab === "users" && (
        <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card [transition:translate_var(--motion-fast),_box-shadow_var(--motion-fast),_border-color_var(--motion-fast)]">
          <h2
            id="admin-user-directory-title"
            className="font-display rtl:font-arabic text-[20px] leading-[30px] font-bold mb-4"
          >
            {t("navigation.userDirectoryTitle") || "User Directory"}
          </h2>
          <UserManagement />
        </div>
      )}

      {activeTab === "content" && (
        <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card">
          <ContentManagement />
        </div>
      )}

      {activeTab === "settings" && (
        <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card">
          <SettingsManagement />
        </div>
      )}

      {activeTab === "moderation" && (
        <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card [transition:translate_var(--motion-fast),_box-shadow_var(--motion-fast),_border-color_var(--motion-fast)]">
          <h2 className="font-display rtl:font-arabic text-[20px] leading-[30px] font-bold mb-4">
            Reported Content Queue
          </h2>
          <p className="text-[14px] text-muted">
            Zero reported threads or replies pending review. All learner content
            is currently compliant.
          </p>
        </div>
      )}
    </div>
  );
}
