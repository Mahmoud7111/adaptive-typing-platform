/**
 * Shared runtime contracts for account requests and public account responses.
 * Both server and browser import these schemas to validate JSON at boundaries.
 * These are API shapes, not database models or authentication implementations.
 */
import { z } from 'zod';
import { experienceLevelSchema } from './enums.js';
import {
  dailyGoalMinutesSchema,
  targetWpmSchema,
  timezoneSchema,
  usernameSchema,
} from './settings.js';
export { profileSchema } from './settings.js';
export {
  publicUserSchema,
  authResponseSchema,
  profileResponseSchema,
} from './user.js';

const email = z.string().trim().toLowerCase().max(255).pipe(z.email());
const fullName = z.string().trim().min(1).max(100);
// Blank optional form input normalizes to undefined so the database stores null
// instead of failing the handle pattern when the user leaves username empty.
const optionalUsername = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  usernameSchema.optional(),
);
// bcrypt accepts at most 72 bytes. The byte check also covers multibyte input;
// a JavaScript string-length limit alone would not enforce that restriction.
const password = z
  .string()
  .min(8)
  .max(72)
  .regex(/[A-Za-z]/)
  .regex(/[0-9]/)
  .refine((value) => new TextEncoder().encode(value).length <= 72);
export const passwordSchema = password;
// Local registration requires full name, email, password and confirmation;
// optional profile fields receive safe defaults per Decision 0014.
// Plain z.object strips unknown fields, including any client-supplied role.
export const registerSchema = z
  .object({
    name: fullName,
    email,
    password,
    confirmPassword: z.string().min(1),
    username: optionalUsername,
    timezone: timezoneSchema.default('UTC'),
    experienceLevel: experienceLevelSchema.default('beginner'),
    targetWpm: targetWpmSchema.default(40),
    dailyGoalMinutes: dailyGoalMinutesSchema.default(10),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ['confirmPassword'],
  });
// Login must accept existing passwords without reapplying new-password policy.
export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(256),
});
export const emailSchema = z.object({ email });
// One-use email verification/reset token; this is not the login JWT cookie.
export const tokenSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
});
export const verifyEmailSchema = z.object({
  email,
  token: tokenSchema.shape.token,
});
export const resetPasswordSchema = z
  .object({
    token: tokenSchema.shape.token,
    password,
    confirmPassword: z.string(),
  })
  .refine(
    (value) => value.password === value.confirmPassword,
    { path: ['confirmPassword'] },
  );
// Authenticated password changes require both the old password and confirmation.
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: password,
    confirmPassword: z.string(),
  })
  .refine((value) => value.newPassword === value.confirmPassword);
// Local accounts confirm deletion with their password; passwordless OAuth-only
// accounts may omit password or supply confirmEmail (still gated by session + CSRF).
export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(256).optional(),
  confirmEmail: email.optional(),
});
export const emailChangeSchema = z.object({
  currentPassword: z.string().min(1),
  newEmail: email,
});
// Current account actions return a message rather than a resource DTO.
export const acknowledgementSchema = z.object({ message: z.string() });

// This describes received JSON only. Transport maps code to a safe local message
// and does not display the optional server message verbatim.
export const apiErrorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string().optional() }),
});
