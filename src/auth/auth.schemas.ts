import { z } from 'zod';
import {
  emailSchema,
  firstNameSchema,
  lastNameSchema,
  passwordSchema,
} from '../common/fields.js';
import { phoneSchema } from '../common/phone.js';
import type { UserResponse } from '../users/user.response.js';
import type { TokenPair } from './token.service.js';

export const requestCodeSchema = z.object({ phone: phoneSchema });
export type RequestCodeBody = z.infer<typeof requestCodeSchema>;

const codeSchema = z
  .string({ error: 'Enter the 6-digit code.' })
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code.');

export const verifyCodeSchema = z.object({
  phone: phoneSchema,
  code: codeSchema,
});
export type VerifyCodeBody = z.infer<typeof verifyCodeSchema>;

export interface RequestCodeResponse {
  /** Seconds before the app offers "Resend". */
  expiresInSeconds: number;
}

export interface VerifyCodeResponse {
  /** Proves the phone was verified; registration needs it. Lasts 30 minutes. */
  signupToken: string;
}

const VERIFY_FIRST = 'Verify your phone number first.';

/** Multipart text fields of POST /auth/register (the photo is the `avatar` file). */
export const registerSchema = z.object({
  signupToken: z.string({ error: VERIFY_FIRST }).trim().min(1, VERIFY_FIRST),
  firstName: firstNameSchema,
  lastName: lastNameSchema,
  email: emailSchema,
  password: passwordSchema,
  /**
   * BUY (the app's only choice for now) or EARN, used to make shopper accounts
   * through the API until the app has a shopper sign-up.
   */
  goal: z
    .enum(['BUY', 'EARN'], { error: 'Choose a goal of BUY or EARN.' })
    .default('BUY'),
});
export type RegisterBody = z.infer<typeof registerSchema>;

export interface AuthResponse extends TokenPair {
  user: UserResponse;
}

export const loginSchema = z.object({
  phone: phoneSchema,
  // Not the sign-up rules: those may change, and an old password must still work.
  password: z
    .string({ error: 'Enter your password.' })
    .trim()
    .min(1, 'Enter your password.'),
});
export type LoginBody = z.infer<typeof loginSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z
    .string({ error: 'Missing refresh token.' })
    .trim()
    .min(1, 'Missing refresh token.'),
});
export type RefreshTokenBody = z.infer<typeof refreshTokenSchema>;

/** POST /me/password/verify: the code sent to the signed-in user's phone. */
export const resetCodeSchema = z.object({ code: codeSchema });
export type ResetCodeBody = z.infer<typeof resetCodeSchema>;

export interface ResetCodeResponse {
  /** Proves the code was right; POST /me/password needs it. Lasts 30 minutes. */
  resetToken: string;
}

const CODE_FIRST = 'Your code has expired. Request a new one.';

/** POST /me/password. Confirming the password is the app's job (prompts/07). */
export const newPasswordSchema = z.object({
  resetToken: z.string({ error: CODE_FIRST }).trim().min(1, CODE_FIRST),
  password: passwordSchema,
});
export type NewPasswordBody = z.infer<typeof newPasswordSchema>;
