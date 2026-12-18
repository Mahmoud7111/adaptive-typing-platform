// Admin workspace view: section navigation lives in the Admin sidebar.
import { useTranslation } from '../../i18n/useTranslation.js';
import { useAdminPing } from './hooks/useAdmin.js';
import { AnalyticsPanel } from './components/AnalyticsPanel.jsx';
import { UserManagement } from './components/UserManagement.jsx';
import { ContentManagement } from './components/ContentManagement.jsx';
import { SettingsManagement } from './components/SettingsManagement.jsx';
import { AuditLogPanel } from './components/AuditLogPanel.jsx';

export function AdminView({ section = 'overview' }) {
  const { t } = useTranslation();
  const adminPing = useAdminPing();

  return (
    <div className="max-w-270 my-0 mx-auto">
      <div className="mb-7 flex min-w-0 flex-col items-start justify-between gap-4 border-b border-border-subtle pb-6">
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
            role={adminPing.isError ? 'alert' : 'status'}
          >
            <span
              className={`size-2 rounded-full ${adminPing.isSuccess ? 'bg-success-accent' : adminPing.isError ? 'bg-error-text' : 'animate-pulse bg-warning-accent'}`}
              aria-hidden="true"
            />
            {adminPing.isPending
              ? 'Checking server-side admin access…'
              : adminPing.isError
                ? 'Could not confirm admin access with the server.'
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
      </div>

      {section === 'overview' && (
        <div className="flex flex-col gap-6">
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

      {section === 'users' && (
        <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card">
          <h2
            id="admin-user-directory-title"
            className="font-display rtl:font-arabic text-[20px] leading-[30px] font-bold mb-4"
          >
            {t('navigation.userDirectoryTitle') || 'User Directory'}
          </h2>
          <UserManagement />
        </div>
      )}

      {section === 'content' && (
        <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card">
          <ContentManagement />
        </div>
      )}

      {section === 'settings' && (
        <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card">
          <SettingsManagement />
        </div>
      )}

      {section === 'audit' && (
        <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card">
          <AuditLogPanel />
        </div>
      )}
    </div>
  );
}
