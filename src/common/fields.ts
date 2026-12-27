import { z } from 'zod';

/**
 * Shared field rules. Every text field is trimmed; email is also lowercased,
 * so saving and lookups always compare the same spelling. The mobile app
 * applies the same rules as the user types (prompts/02-auth.md).
 */

const name = (label: string) =>
  z
    .string({ error: `Enter your ${label}.` })
    .trim()
    .min(1, `Enter your ${label}.`)
    .max(50, `Your ${label} can be at most 50 characters.`);

export const firstNameSchema = name('first name');
export const lastNameSchema = name('last name');

export const emailSchema = z
  .string({ error: 'Enter your email address.' })
  .trim()
  .toLowerCase()
  .max(254, 'That email address is too long.')
  .pipe(z.email('Enter a valid email address.'));

export const PASSWORD_RULES = {
  minLength: 8,
  maxLength: 128,
} as const;

/**
 * At least 8 characters, 1 uppercase letter and 1 number. Trimmed like every
 * other field, on sign-up and on log in alike, so a stray space never locks
 * anyone out.
 */
export const passwordSchema = z
  .string({ error: 'Enter a password.' })
  .trim()
  .min(
    PASSWORD_RULES.minLength,
    `Your password needs at least ${PASSWORD_RULES.minLength} characters.`,
  )
  .max(
    PASSWORD_RULES.maxLength,
    `Your password can be at most ${PASSWORD_RULES.maxLength} characters.`,
  )
  .regex(/[A-Z]/, 'Your password needs at least 1 uppercase letter.')
  .regex(/\d/, 'Your password needs at least 1 number.');
