/**
 * Shared runtime contracts for account requests and public account responses.
 * Both server and browser import these schemas to validate JSON at boundaries.
 * These are API shapes, not database models or authentication implementations.
 */
import { z } from 'zod';
export { profileSchema } from './settings.js';
export {
  publicUserSchema,
  authResponseSchema,
  profileResponseSchema,
} from './user.js';

const email = z.string().trim().toLowerCase().max(255).pipe(z.email());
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
// Registration/reset confirmations are optional API fields, but must match
// when supplied. Plain z.object strips unknown fields, including a client role.
export const registerSchema = z
  .object({ email, password, confirmPassword: z.string().optional() })
  .refine(
    (value) =>
      value.confirmPassword === undefined ||
      value.password === value.confirmPassword,
  );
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
// Account deletion requires password confirmation, even with an active cookie.
export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(256),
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
