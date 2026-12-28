import type { PaymentType, PostStatus } from '../generated/prisma/enums.js';

/** What the API returns for a post. Amounts are in the currency's smallest unit. */
export interface PostResponse {
  id: string;
  category: string;
  note: string;
  budgetAmount: number;
  currency: string;
  paymentType: PaymentType;
  /** Empty for a full payment; otherwise 1st payment first. */
  instalments: { position: number; amount: number }[];
  deliveryAddress: string;
  status: PostStatus;
  items: {
    id: string;
    name: string;
    imageUrl: string | null;
    position: number;
  }[];
  createdAt: string;
}

/** A post row with its items and instalments, as `PostsService` loads it. */
export interface PostWithChildren {
  id: string;
  category: string;
  note: string;
  budgetAmount: number;
  currency: string;
  paymentType: PaymentType;
  deliveryAddress: string;
  status: PostStatus;
  createdAt: Date;
  items: {
    id: string;
    name: string;
    imageUrl: string | null;
    position: number;
  }[];
  instalments: { position: number; amount: number }[];
}

export function toPostResponse(post: PostWithChildren): PostResponse {
  const byPosition = (a: { position: number }, b: { position: number }) =>
    a.position - b.position;
  return {
    id: post.id,
    category: post.category,
    note: post.note,
    budgetAmount: post.budgetAmount,
    currency: post.currency,
    paymentType: post.paymentType,
    instalments: [...post.instalments]
      .sort(byPosition)
      .map(({ position, amount }) => ({ position, amount })),
    deliveryAddress: post.deliveryAddress,
    status: post.status,
    items: [...post.items]
      .sort(byPosition)
      .map(({ id, name, imageUrl, position }) => ({
        id,
        name,
        imageUrl,
        position,
      })),
    createdAt: post.createdAt.toISOString(),
  };
}
