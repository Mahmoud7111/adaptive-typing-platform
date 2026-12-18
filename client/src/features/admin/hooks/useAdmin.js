// Admin React Query hooks: access probe and draft analytics.
// Each hook is owner-scoped so cached data is never shared across accounts.
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  checkAdminAccess,
  createAdminUsersApi,
  createAdminContentApi,
  createAdminSettingsApi,
  fetchAdminAuditLogs,
  fetchAnalytics,
} from '../../../api/admin.js';
import { useAuth } from '../../../hooks/useAuth.js';
import { queryKeys } from '../../../lib/queryKeys.js';

// ---------------------------------------------------------------------------
// Admin access probe
// ---------------------------------------------------------------------------

/**
 * Verifies admin access on mount.
 * Run for every Admin UI session; the server enforces role and session checks.
 *
 * @returns {import('@tanstack/react-query').UseQueryResult<{ message: string }>}
 */
export function useAdminPing() {
  const { user } = useAuth();
  return useQuery({
    queryKey: user
      ? queryKeys.adminAccess(user.id)
      : ['disabled', 'admin-access'],
    queryFn: checkAdminAccess,
    enabled: user?.role === 'admin',
  });
}

// ---------------------------------------------------------------------------
// Analytics hook
// ---------------------------------------------------------------------------

/**
 * Fetches platform analytics for the reporting window.
 * Automatically isolated by owner ID — switching accounts clears cached data.
 * Falls back to a validated development fixture when BE-22 is not yet deployed.
 *
 * @param {{ window?: '7d'|'30d'|'90d', page?: number, pageSize?: number }} [filters={}]
 * @returns {import('@tanstack/react-query').UseQueryResult}
 */
export function useAnalytics(filters = {}) {
  const { user } = useAuth();

  return useQuery({
    queryKey: user
      ? queryKeys.analytics(user.id, filters)
      : ['disabled', 'analytics'],

    queryFn: ({ signal }) => fetchAnalytics(filters, { signal }),

    // Only run when an admin is authenticated.
    enabled: Boolean(user) && user.role === 'admin',

    // Stale after 5 minutes; analytics data does not need to be real-time.
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * FE-18 user-management hooks.
 * The development adapter is disposable and account-scoped; mutations refresh
 * the same validated list rather than inventing rows in the component.
 *
 * @param {{ search?: string, page?: number, pageSize?: number }} [filters={}]
 * @returns {object} Query and mutation state for the protected user directory.
 */
export function useAdminUsers(filters = {}) {
  const { user, csrfToken } = useAuth();
  const queryClient = useQueryClient();
  const api = useMemo(
    () => createAdminUsersApi(
      user,
      {
        csrfToken,
        mode: 'api',
      },
    ),
    [user, csrfToken],
  );

  const list = useQuery({
    queryKey: user
      ? queryKeys.adminUsers(user.id, filters)
      : ['disabled', 'admin-users'],
    queryFn: () => api.list(filters),
    enabled: Boolean(user) && user.role === 'admin',
  });

  async function refresh() {
    await queryClient.invalidateQueries({
      predicate: (query) =>
        query.queryKey[0] === 'owner'
        && query.queryKey[1] === user?.id
        && (query.queryKey[2] === 'admin-users' || query.queryKey[2] === 'admin-audit-logs'),
    });
  }

  const deactivate = useMutation({
    mutationFn: (id) => api.deactivate(id),
    onSuccess: refresh,
  });

  const deleteUser = useMutation({
    mutationFn: (id) => api.delete(id),
    onSuccess: refresh,
  });

  const createAdmin = useMutation({
    mutationFn: (input) => api.createAdmin(input),
    onSuccess: refresh,
  });

  return {
    api,
    source: api.source,
    list,
    deactivate,
    deleteUser,
    createAdmin,
  };
}

/**
 * FE-23 development content-authoring hook.
 * The draft DTO and mutations are account-scoped and never alter live sessions.
 *
 * @returns {object}
 */
export function useAdminContent() {
  const { user, csrfToken } = useAuth();
  const queryClient = useQueryClient();
  const api = useMemo(
    () => createAdminContentApi(
      user,
      {
        csrfToken,
        mode: 'api',
      },
    ),
    [user, csrfToken],
  );

  const content = useQuery({
    queryKey: user
      ? queryKeys.adminContent(user.id)
      : ['disabled', 'admin-content'],
    queryFn: () => api.get(),
    enabled: Boolean(user) && user.role === 'admin',
  });

  const validate = useMutation({
    mutationFn: (input) => api.validate(input),
  });

  const activate = useMutation({
    mutationFn: async (input) => {
      const result = await api.activate(input);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.adminContent(user.id),
      });
      await queryClient.invalidateQueries({
        predicate: (query) =>
          query.queryKey[0] === 'owner'
          && query.queryKey[1] === user?.id
          && query.queryKey[2] === 'admin-audit-logs',
      });
      return result;
    },
  });

  return {
    source: api.source,
    content,
    validate,
    activate,
  };
}

/**
 * FE-23 versioned learning-settings hook.
 * Activation is valid only for future sessions and uses an expected-version guard.
 *
 * @returns {object}
 */
export function useAdminSettings() {
  const { user, csrfToken } = useAuth();
  const queryClient = useQueryClient();
  const api = useMemo(
    () => createAdminSettingsApi(
      user,
      {
        csrfToken,
        mode: 'api',
      },
    ),
    [user, csrfToken],
  );

  const settings = useQuery({
    queryKey: user
      ? queryKeys.adminSettings(user.id)
      : ['disabled', 'admin-settings'],
    queryFn: () => api.get(),
    enabled: Boolean(user) && user.role === 'admin',
  });

  const activate = useMutation({
    mutationFn: async (input) => {
      const result = await api.activate(input);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.adminSettings(user.id),
      });
      await queryClient.invalidateQueries({
        predicate: (query) =>
          query.queryKey[0] === 'owner'
          && query.queryKey[1] === user?.id
          && query.queryKey[2] === 'admin-audit-logs',
      });
      return result;
    },
  });

  return {
    source: api.source,
    settings,
    activate,
  };
}

/**
 * Live owner-scoped Admin Audit Log query (GET /api/v1/admin/audit-logs).
 *
 * @param {{ action?: string, page?: number, pageSize?: number }} [filters={}]
 * @returns {import('@tanstack/react-query').UseQueryResult}
 */
export function useAdminAuditLogs(filters = {}) {
  const { user } = useAuth();
  return useQuery({
    queryKey: user
      ? queryKeys.adminAuditLogs(user.id, filters)
      : ['disabled', 'admin-audit-logs'],
    queryFn: ({ signal }) => fetchAdminAuditLogs(filters, { signal }),
    enabled: Boolean(user) && user.role === 'admin',
  });
}
