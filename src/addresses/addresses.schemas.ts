import { z } from 'zod';

/** Limits from prompts/08-addresses.md (the same 200 as a post's address). */
export const ADDRESS_LIMITS = { min: 5, max: 200 } as const;

export const ADDRESS_MESSAGES = {
  empty: 'Enter the address.',
  tooShort: `The address needs at least ${ADDRESS_LIMITS.min} characters.`,
  tooLong: `The address can be at most ${ADDRESS_LIMITS.max} characters.`,
} as const;

/** Trimmed, with every run of spaces and line breaks as one space. */
export const tidyAddress = (value: string) => value.trim().replace(/\s+/g, ' ');

/** What makes two addresses the same: case and spacing don't count. */
export const addressKey = (address: string) =>
  tidyAddress(address).toLowerCase();

/** JSON body of POST /me/addresses. */
export const createAddressSchema = z.object({
  address: z
    .string({ error: ADDRESS_MESSAGES.empty })
    .transform(tidyAddress)
    .pipe(
      z
        .string()
        .min(1, ADDRESS_MESSAGES.empty)
        .min(ADDRESS_LIMITS.min, ADDRESS_MESSAGES.tooShort)
        .max(ADDRESS_LIMITS.max, ADDRESS_MESSAGES.tooLong),
    ),
});

export type CreateAddressBody = z.infer<typeof createAddressSchema>;
