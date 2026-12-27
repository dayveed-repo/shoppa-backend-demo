import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { z } from 'zod';

/** Countries sign-up and log in accept. Nigeria only for now (prompts/01-auth.md). */
export const DEFAULT_COUNTRY = 'NG' as const;

export const INVALID_PHONE_MESSAGE = 'Enter a valid Nigerian phone number.';

/**
 * Reads a phone number the way a Nigerian user types it (`0803…`, `803…`,
 * `234803…`, `+234 803…`) and returns it in E.164 (`+2348031234567`), or
 * `null` when it isn't a valid Nigerian number. Checked against the country's
 * numbering rules offline; no API call.
 */
export function toE164(input: string): string | null {
  const parsed = parsePhoneNumberFromString(input.trim(), DEFAULT_COUNTRY);
  if (!parsed?.isValid() || parsed.country !== DEFAULT_COUNTRY) return null;
  return parsed.number;
}

/** Zod field: any accepted spelling in, E.164 out. */
export const phoneSchema = z
  .string({ error: INVALID_PHONE_MESSAGE })
  .trim()
  .transform((value, ctx) => {
    const e164 = toE164(value);
    if (!e164) {
      ctx.addIssue({ code: 'custom', message: INVALID_PHONE_MESSAGE });
      return z.NEVER;
    }
    return e164;
  });
