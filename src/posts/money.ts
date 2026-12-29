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
 * Every part is `total / parts` rounded down and the last takes what's left
 * (prompts/06-wallet-payments.md): 5000000 in 3 → 1666666, 1666666, 1666668.
 */
export function splitAmount(total: number, parts: number): number[] {
  if (!Number.isInteger(total) || total < 0) {
    throw new RangeError('total must be a whole, non-negative number');
  }
  if (!Number.isInteger(parts) || parts < 1) {
    throw new RangeError('parts must be a whole number of at least 1');
  }
  const base = Math.floor(total / parts);
  const last = total - base * (parts - 1);
  return Array.from({ length: parts }, (_, i) =>
    i === parts - 1 ? last : base,
  );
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

/** Later payments are due this many days apart (1st on the order day). */
export const PAYMENT_DAYS_APART = 7;

/** Lagos is UTC+1 all year (no daylight saving). */
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The calendar date in Lagos at `now`, as midnight UTC of that date: the form
 * Prisma reads and writes a Postgres `date` column in.
 */
export function lagosDate(now: Date): Date {
  const local = new Date(now.getTime() + LAGOS_OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()),
  );
}

export interface OrderPaymentPlan extends InstalmentPlan {
  /** Pay-by date (a `date` column): the order day, then every 7 days. */
  dueOn: Date;
}

/**
 * The scheduled payments of an order. Unlike a post's preview, a full payment
 * is one row too, so every order is paid the same way. Amounts come from the
 * offer's price and add up to it exactly; the last carries any leftover.
 */
export function planOrderPayments(
  paymentType: PaymentType,
  priceAmount: number,
  now: Date,
): OrderPaymentPlan[] {
  const count = PAYMENT_COUNT[paymentType];
  if (priceAmount < count) {
    throw new RangeError('price must be at least one smallest unit a payment');
  }
  const first = lagosDate(now).getTime();
  return splitAmount(priceAmount, count).map((amount, i) => ({
    position: i + 1,
    amount,
    dueOn: new Date(first + i * PAYMENT_DAYS_APART * DAY_MS),
  }));
}
