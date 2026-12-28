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

export const verifyCodeSchema = z.object({
  phone: phoneSchema,
  code: z
    .string({ error: 'Enter the 6-digit code.' })
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code.'),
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
