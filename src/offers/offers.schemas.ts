import { z } from 'zod';
import { BUDGET_LIMITS } from '../posts/money.js';

/** Limits from prompts/04-offers.md. Prices share the budget's limits. */
export const OFFER_LIMITS = {
  priceMin: BUDGET_LIMITS.min,
  priceMax: BUDGET_LIMITS.max,
  messageMax: 500,
} as const;

const formatNaira = (n: number) => `₦${n.toLocaleString('en-NG')}`;

/** JSON body of POST /posts/:id/offers. The price is whole naira; the message is trimmed. */
export const createOfferSchema = z.object({
  price: z
    .number({ error: 'Enter your price.' })
    .int('Enter your price in whole naira.')
    .min(
      OFFER_LIMITS.priceMin,
      `Enter a price of at least ${formatNaira(OFFER_LIMITS.priceMin)}.`,
    )
    .max(
      OFFER_LIMITS.priceMax,
      `Your price can be at most ${formatNaira(OFFER_LIMITS.priceMax)}.`,
    ),
  message: z
    .string({ error: 'Write a message to the buyer.' })
    .trim()
    .min(1, 'Write a message to the buyer.')
    .max(
      OFFER_LIMITS.messageMax,
      `Your message can be at most ${OFFER_LIMITS.messageMax} characters.`,
    ),
});

export type CreateOfferBody = z.infer<typeof createOfferSchema>;
