/** Canonical wire enums shared by account, session and learning DTOs. */
import { z } from 'zod';

export const userRoleSchema = z.enum(['student', 'admin']);
export const authProviderSchema = z.enum(['local', 'google']);
export const experienceLevelSchema = z.enum([
  'beginner',
  'intermediate',
  'advanced',
]);
export const themePreferenceSchema = z.enum(['light', 'dark', 'system']);
export const uiLocaleSchema = z.enum(['en', 'ar']);
// Session history and assignments share the complete SRS mode vocabulary.
export const sessionModeSchema = z.enum([
  'placement',
  'lesson',
  'practice',
  'review',
]);
export const sessionSourceSchema = z.enum(['cache', 'llm', 'fallback']);
export const sessionStatusSchema = z.enum(['created', 'completed', 'abandoned']);
export const keyProgressStatusSchema = z.enum([
  'locked',
  'in_progress',
  'mastered',
]);
