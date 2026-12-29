import type { OrderStatus, PaymentType } from '../generated/prisma/enums.js';

/** One order as the API returns it, to its buyer or its shopper. Smallest units. */
export interface OrderResponse {
  id: string;
  postId: string;
  offerId: string;
  conversationId: string | null;
  status: OrderStatus;
  priceAmount: number;
  currency: string;
  paymentType: PaymentType;
  /** Paid by the buyer and not yet paid out to the shopper. */
  heldAmount: number;
  paidAmount: number;
  leftAmount: number;
  /** 1st payment first. `dueOn` is a Lagos date, YYYY-MM-DD. */
  payments: {
    position: number;
    amount: number;
    dueOn: string;
    paidAt: string | null;
  }[];
  completedAt: string | null;
  createdAt: string;
}

/** What every order read selects, so responses are always built the same way. */
export const ORDER_SELECT = {
  id: true,
  postId: true,
  offerId: true,
  buyerId: true,
  shopperId: true,
  status: true,
  priceAmount: true,
  currency: true,
  paymentType: true,
  heldAmount: true,
  completedAt: true,
  createdAt: true,
  payments: {
    orderBy: { position: 'asc' },
    select: {
      id: true,
      position: true,
      amount: true,
      dueOn: true,
      paidAt: true,
    },
  },
  offer: { select: { conversation: { select: { id: true } } } },
} as const;

export interface OrderRow {
  id: string;
  postId: string;
  offerId: string;
  buyerId: string;
  shopperId: string;
  status: OrderStatus;
  priceAmount: number;
  currency: string;
  paymentType: PaymentType;
  heldAmount: number;
  completedAt: Date | null;
  createdAt: Date;
  payments: {
    id: string;
    position: number;
    amount: number;
    dueOn: Date;
    paidAt: Date | null;
  }[];
  offer: { conversation: { id: string } | null };
}

export function toOrderResponse(row: OrderRow): OrderResponse {
  const payments = [...row.payments].sort((a, b) => a.position - b.position);
  const paidAmount = payments
    .filter((p) => p.paidAt)
    .reduce((sum, p) => sum + p.amount, 0);
  return {
    id: row.id,
    postId: row.postId,
    offerId: row.offerId,
    conversationId: row.offer.conversation?.id ?? null,
    status: row.status,
    priceAmount: row.priceAmount,
    currency: row.currency,
    paymentType: row.paymentType,
    heldAmount: row.heldAmount,
    paidAmount,
    leftAmount: row.priceAmount - paidAmount,
    payments: payments.map((p) => ({
      position: p.position,
      amount: p.amount,
      dueOn: p.dueOn.toISOString().slice(0, 10),
      paidAt: p.paidAt?.toISOString() ?? null,
    })),
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const ORDINALS = ['1st', '2nd', '3rd'];

/** A payment's history title: "Grocery · 1st of 3", or just the category in full. */
export function paymentTitle(
  category: string,
  position: number,
  of: number,
): string {
  if (of === 1) return category;
  return `${category} · ${ORDINALS[position - 1] ?? `${position}th`} of ${of}`;
}
