import { z } from 'zod';
import { toMinorUnits } from '../posts/money.js';

/** Limits from prompts/06-wallet-payments.md, in whole naira. */
export const WALLET_LIMITS = {
  topUpMin: 100,
  topUpMax: 10_000_000,
  maxBalance: 10_000_000,
} as const;

/** The most a wallet can hold, in kobo. The database refuses more too. */
export const MAX_BALANCE_AMOUNT = toMinorUnits(WALLET_LIMITS.maxBalance);

/** The app made a bad `clientId`, or reused one for another request. */
export const SEND_REQUEST_AGAIN = 'Send the request again.';

/** Whole naira as people read it: ₦10,000,000. */
export const formatNaira = (naira: number) =>
  `₦${naira.toLocaleString('en-NG')}`;

/** Kobo as people read it: ₦16,666.68, or ₦25,000 when there are no kobo. */
export function formatKobo(kobo: number): string {
  const naira = kobo / 100;
  return `₦${naira.toLocaleString('en-NG', {
    minimumFractionDigits: Number.isInteger(naira) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Every money request carries one: made by the app once, reused on retry. */
export const clientIdSchema = z.uuid({ error: SEND_REQUEST_AGAIN });

/** JSON body of POST /me/wallet/top-ups. The amount is whole naira. */
export const topUpSchema = z.object({
  clientId: clientIdSchema,
  amount: z
    .number({ error: 'Enter an amount.' })
    .int('Enter the amount in whole naira.')
    .min(
      WALLET_LIMITS.topUpMin,
      `Top up at least ${formatNaira(WALLET_LIMITS.topUpMin)}.`,
    )
    .max(
      WALLET_LIMITS.topUpMax,
      `Top up at most ${formatNaira(WALLET_LIMITS.topUpMax)}.`,
    ),
});

export type TopUpBody = z.infer<typeof topUpSchema>;
