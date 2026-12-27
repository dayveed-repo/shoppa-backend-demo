import { z } from 'zod';
import { phoneSchema } from '../common/phone.js';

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
