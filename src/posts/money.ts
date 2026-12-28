import type { PaymentType } from '../generated/prisma/enums.js';

/**
 * Money rules for posts (prompts/02-create-post.md). Amounts are whole
 * numbers in the currency's smallest unit (kobo for NGN), next to a
 * `currency` code, so another currency can be added without renaming fields.
 */

/** Only naira for now. */
export const POST_CURRENCY = 'NGN';

/** Smallest units per main unit: 100 kobo in a naira. */
export const MINOR_UNITS: Record<typeof POST_CURRENCY, number> = { NGN: 100 };

/** Budget limits in whole naira, as the buyer types them. */
export const BUDGET_LIMITS = { min: 1, max: 10_000_000 } as const;

/** Whole naira → kobo. */
export function toMinorUnits(whole: number): number {
  return whole * MINOR_UNITS[POST_CURRENCY];
}

/** How many payments each payment type splits the budget into. */
export const PAYMENT_COUNT: Record<PaymentType, number> = {
  FULL: 1,
  TWO_INSTALMENTS: 2,
  THREE_INSTALMENTS: 3,
};

/**
 * Splits `total` into `parts` whole amounts that add up to `total` exactly.
 * Uneven splits put the extra smallest units on the earliest payments:
 * 5000000 in 3 → 1666667, 1666667, 1666666.
 */
export function splitAmount(total: number, parts: number): number[] {
  if (!Number.isInteger(total) || total < 0) {
    throw new RangeError('total must be a whole, non-negative number');
  }
  if (!Number.isInteger(parts) || parts < 1) {
    throw new RangeError('parts must be a whole number of at least 1');
  }
  const base = Math.floor(total / parts);
  const extra = total % parts;
  return Array.from({ length: parts }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface InstalmentPlan {
  /** 1st payment = 1. */
  position: number;
  amount: number;
}

/** The instalment rows for a post. `FULL` has none. */
export function planInstalments(
  paymentType: PaymentType,
  budgetAmount: number,
): InstalmentPlan[] {
  const count = PAYMENT_COUNT[paymentType];
  if (count === 1) return [];
  return splitAmount(budgetAmount, count).map((amount, i) => ({
    position: i + 1,
    amount,
  }));
}
