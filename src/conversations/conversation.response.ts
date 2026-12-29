import type { PageInfo } from '../common/paging.js';
import type { OfferStatus } from '../generated/prisma/enums.js';
import { shortName } from '../offers/offer.response.js';
import {
  toOrderResponse,
  type OrderResponse,
  type OrderRow,
} from '../orders/order.response.js';
import {
  toPostResponse,
  type PostResponse,
  type PostWithChildren,
} from '../posts/post.response.js';

/** Which side of the chat the caller is on. */
export type ChatRole = 'BUYER' | 'SHOPPER';

/** The other person, as much as the chat shows: never a phone or email. */
export interface ChatPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/** One row of GET /me/conversations. */
export interface ConversationSummary {
  id: string;
  post: { id: string; category: string };
  other: ChatPerson;
  role: ChatRole;
  /** Null only for a chat with no messages (every chat starts with the offer's). */
  lastMessage: {
    id: string;
    body: string | null;
    imageCount: number;
    mine: boolean;
    createdAt: string;
  } | null;
  /** Messages from the other person the caller hasn't read. */
  unreadCount: number;
  lastMessageAt: string;
}

export interface ConversationPage extends PageInfo {
  conversations: ConversationSummary[];
}

/** GET /me/conversations/:id: the chat's header and its post in full. */
export interface ConversationDetail {
  id: string;
  role: ChatRole;
  other: ChatPerson;
  offer: {
    id: string;
    priceAmount: number;
    currency: string;
    status: OfferStatus;
  };
  /** Made when the buyer pays the offer; null until then. */
  order: OrderResponse | null;
  post: PostResponse;
}

interface PersonRow {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
}

export interface ConversationSummaryRow {
  id: string;
  buyerId: string;
  lastMessageAt: Date;
  post: { id: string; category: string };
  buyer: PersonRow;
  shopper: PersonRow;
  messages: {
    id: string;
    senderId: string;
    body: string | null;
    createdAt: Date;
    _count: { images: number };
  }[];
  _count: { messages: number };
}

export interface ConversationDetailRow {
  id: string;
  buyerId: string;
  buyer: PersonRow;
  shopper: PersonRow;
  offer: {
    id: string;
    priceAmount: number;
    currency: string;
    status: OfferStatus;
    order: OrderRow | null;
  };
  post: PostWithChildren;
}

const toPerson = (row: PersonRow): ChatPerson => ({
  id: row.id,
  name: shortName(row.firstName, row.lastName),
  avatarUrl: row.avatarUrl,
});

/** The caller's side, and the person on the other side. */
function sides(
  row: { buyerId: string; buyer: PersonRow; shopper: PersonRow },
  userId: string,
): { role: ChatRole; other: ChatPerson } {
  return row.buyerId === userId
    ? { role: 'BUYER', other: toPerson(row.shopper) }
    : { role: 'SHOPPER', other: toPerson(row.buyer) };
}

export function toConversationSummary(
  row: ConversationSummaryRow,
  userId: string,
): ConversationSummary {
  const last = row.messages[0];
  return {
    id: row.id,
    post: { id: row.post.id, category: row.post.category },
    ...sides(row, userId),
    lastMessage: last
      ? {
          id: last.id,
          body: last.body,
          imageCount: last._count.images,
          mine: last.senderId === userId,
          createdAt: last.createdAt.toISOString(),
        }
      : null,
    unreadCount: row._count.messages,
    lastMessageAt: row.lastMessageAt.toISOString(),
  };
}

export function toConversationDetail(
  row: ConversationDetailRow,
  userId: string,
): ConversationDetail {
  return {
    id: row.id,
    ...sides(row, userId),
    offer: {
      id: row.offer.id,
      priceAmount: row.offer.priceAmount,
      currency: row.offer.currency,
      status: row.offer.status,
    },
    order: row.offer.order ? toOrderResponse(row.offer.order) : null,
    post: toPostResponse(row.post),
  };
}
