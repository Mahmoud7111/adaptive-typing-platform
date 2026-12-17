/** Shared account presentation and profile-setting request contracts. */
import { z } from 'zod';
import {
  experienceLevelSchema,
  themePreferenceSchema,
  uiLocaleSchema,
} from './enums.js';

/**
 * Validates an IANA timezone identifier using the runtime Intl database so
 * registration and profile updates enforce the same calendar boundary.
 */
export const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  });

/** Target typing speed in words per minute (WPM). */
export const targetWpmSchema = z.number().int().min(10).max(250);

/** Daily practice goal in minutes. */
export const dailyGoalMinutesSchema = z.number().int().min(1).max(240);

/**
 * Optional unique display handle (3-30 lowercase alphanumeric characters,
 * underscores or hyphens). Normalized to lowercase so uniqueness is consistent.
 */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_-]{3,30}$/);

export const preferencesSchema = z
  .object({
    themePreference: themePreferenceSchema.optional(),
    uiLocale: uiLocaleSchema.optional(),
  })
  .strict();

// PATCH preserves omitted fields and rejects an empty or unknown-field update.
export const profileSchema = z
  .object({
    name: z.string().trim().max(100).nullable().optional(),
    username: usernameSchema.nullable().optional(),
    experienceLevel: experienceLevelSchema.optional(),
    timezone: timezoneSchema.optional(),
    targetWpm: targetWpmSchema.optional(),
    dailyGoalMinutes: dailyGoalMinutesSchema.optional(),
    largeText: z.boolean().optional(),
    reducedPressure: z.boolean().optional(),
    preferences: preferencesSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
