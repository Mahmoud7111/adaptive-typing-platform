// Draft public/admin user DTO schemas for FE-18 and BE-21.
// These shapes exclude credentials, private keystroke data and session secrets.
import { z } from 'zod';
import { passwordSchema } from './auth.js';

export const adminUserRoleSchema = z.enum(['admin', 'student']);

export const adminUserSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  email: z.string().email().max(254),
  role: adminUserRoleSchema,
  isActive: z.boolean(),
  isLastActiveAdmin: z.boolean(),
});

export const adminUserFiltersSchema = z.object({
  search: z.string().trim().max(254).default(''),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminUserListSchema = z.object({
  items: z.array(adminUserSchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  totalItems: z.number().int().min(0),
  totalPages: z.number().int().min(1),
});

export const createAdminSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254),
}).strict();

/**
 * Server-side admin provisioning payload requiring an explicit strong password.
 * Keeps `createAdminSchema` unchanged for existing FE-18 form/fixture tests.
 */
export const createAdminRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  password: passwordSchema,
}).strict();

export const adminDeleteUserResponseSchema = z.object({
  id: z.string().uuid(),
  deleted: z.literal(true),
}).strict();

export const adminRevokeSessionsResponseSchema = z.object({
  id: z.string().uuid(),
  revokedSessions: z.number().int().min(0),
}).strict();

export const adminAuditLogFiltersSchema = z.object({
  action: z.string().trim().max(100).default(''),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminAuditLogEntrySchema = z.object({
  id: z.string().uuid(),
  action: z.string().min(1),
  adminName: z.string().nullable(),
  adminEmail: z.string().nullable(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  details: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.iso.datetime(),
}).strict();

export const adminAuditLogListSchema = z.object({
  items: z.array(adminAuditLogEntrySchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  totalItems: z.number().int().min(0),
  totalPages: z.number().int().min(1),
}).strict();
