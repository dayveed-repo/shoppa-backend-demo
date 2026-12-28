import type { PageInfo } from '../common/paging.js';
import type { OfferStatus } from '../generated/prisma/enums.js';

/** What POST /posts/:id/offers returns. Amounts are in the currency's smallest unit. */
export interface OfferResponse {
  id: string;
  postId: string;
  priceAmount: number;
  currency: string;
  status: OfferStatus;
  conversationId: string;
  createdAt: string;
}

/** One offer in the post owner's list. */
export interface OfferSummary {
  id: string;
  priceAmount: number;
  currency: string;
  status: OfferStatus;
  conversationId: string | null;
  createdAt: string;
  /** Only what the buyer needs to see: never the shopper's full last name or contacts. */
  shopper: { id: string; name: string; avatarUrl: string | null };
}

export interface OfferPage extends PageInfo {
  offers: OfferSummary[];
}

/** "Adamu Garbinus" → "Adamu G.". */
export function shortName(firstName: string, lastName: string): string {
  const initial = lastName.trim().charAt(0).toUpperCase();
  return initial ? `${firstName.trim()} ${initial}.` : firstName.trim();
}

export interface OfferRow {
  id: string;
  postId: string;
  priceAmount: number;
  currency: string;
  status: OfferStatus;
  createdAt: Date;
  conversation: { id: string } | null;
}

export interface OfferSummaryRow {
  id: string;
  priceAmount: number;
  currency: string;
  status: OfferStatus;
  createdAt: Date;
  conversation: { id: string } | null;
  shopper: {
    id: string;
    firstName: string;
    lastName: string;
    avatarUrl: string | null;
  };
}

export function toOfferResponse(row: OfferRow): OfferResponse {
  return {
    id: row.id,
    postId: row.postId,
    priceAmount: row.priceAmount,
    currency: row.currency,
    status: row.status,
    // Created in the same write as the offer, so it is always there.
    conversationId: row.conversation!.id,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toOfferSummary(row: OfferSummaryRow): OfferSummary {
  return {
    id: row.id,
    priceAmount: row.priceAmount,
    currency: row.currency,
    status: row.status,
    conversationId: row.conversation?.id ?? null,
    createdAt: row.createdAt.toISOString(),
    shopper: {
      id: row.shopper.id,
      name: shortName(row.shopper.firstName, row.shopper.lastName),
      avatarUrl: row.shopper.avatarUrl,
    },
  };
}
