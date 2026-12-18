/**
 * Live Admin Audit Log panel backed by GET /api/v1/admin/audit-logs.
 * Displays immutable, secret-free administrative action history with
 * action filtering, pagination, and full Light/Dark + EN/AR RTL support.
 */
import { useState } from 'react';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { Loading } from '../../../components/Loading.jsx';
import { ErrorMessage } from '../../../components/ErrorMessage.jsx';
import { EmptyState } from '../../../components/EmptyState.jsx';
import { useAdminAuditLogs } from '../hooks/useAdmin.js';

function formatTimestamp(isoString, locale) {
  const date = new Date(isoString);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

function summarizeDetails(details) {
  if (!details || typeof details !== 'object') return '—';
  const pairs = Object.entries(details)
    .slice(0, 4)
    .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`);
  return pairs.length > 0 ? pairs.join(' · ') : '—';
}

export function AuditLogPanel() {
  const { t, locale, isRTL } = useTranslation();
  const [actionFilter, setActionFilter] = useState('');
  const [page, setPage] = useState(1);

  const query = useAdminAuditLogs({
    action: actionFilter.trim(),
    page,
    pageSize: 20,
  });

  const data = query.data;
  const items = data?.items ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display rtl:font-arabic text-[20px] leading-[30px] font-bold">
            {t('adminAudit.title')}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {t('adminAudit.description')}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
            <span>{t('adminAudit.filterAction')}</span>
            <input
              type="search"
              value={actionFilter}
              onChange={(event) => {
                setActionFilter(event.target.value);
                setPage(1);
              }}
              placeholder={t('adminAudit.filterPlaceholder')}
              className="min-h-11 rounded-control border border-border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </label>
          <button
            type="button"
            onClick={() => query.refetch()}
            disabled={query.isFetching}
            className="min-h-11 rounded-control border border-border-control bg-surface px-4 py-2 text-sm font-bold text-ink hover:bg-subtle disabled:opacity-50"
          >
            {t('adminAudit.refresh')}
          </button>
        </div>
      </div>

      {query.isPending ? (
        <Loading labelKey="adminAudit.loading" />
      ) : query.isError ? (
        <ErrorMessage
          error={query.error}
          title={t('adminAudit.errorTitle')}
          message={t('adminAudit.errorDescription')}
          onRetry={() => query.refetch()}
          retrying={query.isFetching}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={t('adminAudit.emptyTitle')}
          description={t('adminAudit.emptyDescription')}
        />
      ) : (
        <>
          <div
            role="region"
            aria-label={t('adminAudit.tableLabel')}
            tabIndex={0}
            className="overflow-x-auto rounded-card border border-border-subtle"
          >
            <table
              className={`w-full min-w-[700px] border-collapse text-sm ${
                isRTL ? 'text-right' : 'text-left'
              }`}
            >
              <thead>
                <tr className="border-b border-border-subtle bg-subtle/50 text-xs text-muted">
                  <th className="px-4 py-3">{t('adminAudit.colTime')}</th>
                  <th className="px-4 py-3">{t('adminAudit.colAction')}</th>
                  <th className="px-4 py-3">{t('adminAudit.colAdmin')}</th>
                  <th className="px-4 py-3">{t('adminAudit.colTarget')}</th>
                  <th className="px-4 py-3">{t('adminAudit.colDetails')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-border-subtle last:border-0"
                  >
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">
                      {formatTimestamp(entry.createdAt, locale)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        dir="ltr"
                        className="inline-block rounded-md bg-subtle px-2 py-0.5 font-mono text-xs font-bold text-ink"
                      >
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-ink">
                        {entry.adminName || t('adminAudit.systemActor')}
                      </div>
                      {entry.adminEmail && (
                        <div className="font-mono text-muted" dir="ltr">
                          {entry.adminEmail}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted" dir="ltr">
                      {entry.targetType || '—'}
                      {entry.targetId ? ` · ${entry.targetId.slice(0, 12)}` : ''}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted" dir="ltr">
                      {summarizeDetails(entry.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <p className="text-muted">
                {t('adminUsers.page', {
                  page: data.page,
                  total: data.totalPages,
                })}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={data.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-11 rounded-control border border-border-control bg-surface px-4 py-2 font-bold text-ink hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t('progress.previousPage')}
                </button>
                <button
                  type="button"
                  disabled={data.page >= data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="min-h-11 rounded-control border border-border-control bg-surface px-4 py-2 font-bold text-ink hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t('progress.nextPage')}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
