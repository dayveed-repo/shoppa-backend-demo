import { randomUUID } from 'node:crypto';
import { Prisma } from '../../src/generated/prisma/client.js';

/**
 * An in-memory stand-in for the parts of PrismaService the auth, post, offer
 * and chat code use.
 * Enforces the same unique fields (phone, email, tokenHash) and throws
 * Prisma's real P2002 error, so clash handling is tested for real.
 * The database itself is covered by the end-to-end tests (step 8).
 */
interface UserRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  passwordHash: string;
  avatarUrl: string | null;
  goal: 'BUY' | 'EARN';
  createdAt: Date;
  updatedAt: Date;
}

interface TokenRow {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
}

interface PostRow {
  id: string;
  buyerId: string;
  category: string;
  note: string;
  budgetAmount: number;
  currency: string;
  paymentType: 'FULL' | 'TWO_INSTALMENTS' | 'THREE_INSTALMENTS';
  deliveryAddress: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED';
  clientId: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: {
    id: string;
    name: string;
    imageUrl: string | null;
    position: number;
  }[];
  instalments: { id: string; position: number; amount: number }[];
}

interface PostCreateData {
  buyerId: string;
  clientId?: string | null;
  category: string;
  note: string;
  budgetAmount: number;
  currency?: string;
  paymentType: PostRow['paymentType'];
  deliveryAddress: string;
  items: {
    create: { name: string; imageUrl: string | null; position: number }[];
  };
  instalments: { create: { position: number; amount: number }[] };
}

interface OfferRow {
  id: string;
  postId: string;
  shopperId: string;
  priceAmount: number;
  currency: string;
  status: 'PENDING';
  createdAt: Date;
  updatedAt: Date;
}

interface ConversationRow {
  id: string;
  offerId: string;
  postId: string;
  buyerId: string;
  shopperId: string;
  lastMessageAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface MessageRow {
  id: string;
  conversationId: string;
  senderId: string;
  body: string | null;
  clientId: string | null;
  readAt: Date | null;
  createdAt: Date;
}

interface MessageImageRow {
  id: string;
  messageId: string;
  url: string;
  width: number;
  height: number;
  position: number;
  createdAt: Date;
}

interface OfferCreateData {
  postId: string;
  shopperId: string;
  priceAmount: number;
  currency?: string;
  conversation: {
    create: {
      postId: string;
      buyerId: string;
      shopperId: string;
      lastMessageAt?: Date;
      messages: {
        create: { senderId: string; body: string; createdAt?: Date };
      };
    };
  };
}

type Where = Record<string, unknown>;

type Order = Record<string, 'asc' | 'desc'>;

/** Sorts by each key in turn, like Prisma's `orderBy` array. */
const byOrder =
  <T extends object>(orderBy: Order[]) =>
  (a: T, b: T): number => {
    for (const order of orderBy) {
      const [key, dir] = Object.entries(order)[0];
      const x = a[key as keyof T] as number | string | Date;
      const y = b[key as keyof T] as number | string | Date;
      if (x < y) return dir === 'asc' ? -1 : 1;
      if (x > y) return dir === 'asc' ? 1 : -1;
    }
    return 0;
  };

/** `include` of a post's children, in position order like the service asks. */
const withChildren = (row: PostRow) => {
  const copy = structuredClone(row);
  copy.items.sort((a, b) => a.position - b.position);
  copy.instalments.sort((a, b) => a.position - b.position);
  return copy;
};

/** A field test: a plain value means equals; `{ not }` and `{ in }` like Prisma's. */
const fieldMatches = (actual: unknown, wanted: unknown): boolean => {
  if (wanted instanceof Date) {
    return actual instanceof Date && actual.getTime() === wanted.getTime();
  }
  if (wanted !== null && typeof wanted === 'object') {
    const op = wanted as { not?: unknown; in?: unknown[] };
    if ('not' in op) return actual !== op.not;
    if ('in' in op) return op.in!.includes(actual);
  }
  return actual === wanted;
};

const matches = (row: object, where: Where): boolean =>
  Object.entries(where).every(([key, value]) =>
    key === 'OR'
      ? (value as Where[]).some((w) => matches(row, w))
      : fieldMatches((row as Record<string, unknown>)[key], value),
  );

const pick = <T extends object>(row: T, select?: Record<string, boolean>) =>
  select
    ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k as keyof T]]))
    : { ...row };

const missingRelation = () =>
  new Prisma.PrismaClientKnownRequestError('Foreign key constraint violated', {
    code: 'P2003',
    clientVersion: 'fake',
  });

const uniqueClash = (field: string) =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'fake',
    meta: { target: [field] },
  });

export function createFakePrisma() {
  const users: UserRow[] = [];
  const refreshTokens: TokenRow[] = [];
  const posts: PostRow[] = [];
  const offers: OfferRow[] = [];
  const conversations: ConversationRow[] = [];
  const messages: MessageRow[] = [];
  const messageImages: MessageImageRow[] = [];

  const person = (id: string) => {
    const u = users.find((row) => row.id === id)!;
    return {
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      avatarUrl: u.avatarUrl,
    };
  };

  const postBrief = (id: string) => {
    const p = posts.find((row) => row.id === id)!;
    return { id: p.id, category: p.category };
  };

  const imagesOf = (messageId: string) =>
    messageImages
      .filter((i) => i.messageId === messageId)
      .sort((a, b) => a.position - b.position);

  /** A message as the service selects it: its fields plus photos in order. */
  const withImages = (m: MessageRow) => ({
    ...m,
    images: imagesOf(m.id).map(({ url, width, height }) => ({
      url,
      width,
      height,
    })),
  });

  /** A chat filter that also understands `messages: { some: {...} }`. */
  const chatMatches =
    (where: Where) =>
    (c: ConversationRow): boolean => {
      const { messages: some, ...rest } = where as Where & {
        messages?: { some: Where };
      };
      if (!matches(c, rest)) return false;
      if (!some) return true;
      return messages.some(
        (m) => m.conversationId === c.id && matches(m, some.some),
      );
    };

  const conversationOf = (offerId: string) => {
    const row = conversations.find((c) => c.offerId === offerId);
    return row ? { id: row.id } : null;
  };

  const client = {
    users,
    refreshTokens,
    posts,
    offers,
    conversations,
    messages,
    messageImages,
    /** Array form only: runs the queries and returns their results in order. */
    $transaction: async <T extends readonly unknown[]>(queries: T) =>
      Promise.all(queries) as Promise<{
        -readonly [K in keyof T]: Awaited<T[K]>;
      }>,
    /** Nested create of a post with its items and instalments, like Prisma's. */
    post: {
      count: async ({ where }: { where: Where }) =>
        posts.filter((p) => matches(p, where)).length,
      findMany: async ({
        where,
        orderBy,
        skip = 0,
        take,
      }: {
        where: Where;
        orderBy: Order[];
        skip?: number;
        take?: number;
        select?: unknown;
      }) =>
        posts
          .filter((p) => matches(p, where))
          .sort(byOrder<PostRow>(orderBy))
          .slice(skip, take === undefined ? undefined : skip + take)
          .map((p) => {
            const {
              items,
              instalments: _instalments,
              note: _note,
              buyerId: _buyerId,
              updatedAt: _updatedAt,
              ...rest
            } = structuredClone(p);
            return { ...rest, _count: { items: items.length } };
          }),
      findFirst: async ({ where }: { where: Where; include?: unknown }) => {
        const row = posts.find((p) => matches(p, where));
        return row ? withChildren(row) : null;
      },
      create: async ({ data }: { data: PostCreateData }) => {
        if (!users.some((u) => u.id === data.buyerId)) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Foreign key constraint violated',
            { code: 'P2003', clientVersion: 'fake' },
          );
        }
        const clientId = data.clientId ?? null;
        if (
          clientId &&
          posts.some(
            (p) => p.buyerId === data.buyerId && p.clientId === clientId,
          )
        ) {
          throw uniqueClash('client_id');
        }
        const now = new Date();
        const row: PostRow = {
          id: randomUUID(),
          buyerId: data.buyerId,
          clientId,
          category: data.category,
          note: data.note,
          budgetAmount: data.budgetAmount,
          currency: data.currency ?? 'NGN',
          paymentType: data.paymentType,
          deliveryAddress: data.deliveryAddress,
          status: 'OPEN',
          createdAt: now,
          updatedAt: now,
          items: data.items.create.map((item) => ({
            id: randomUUID(),
            ...item,
          })),
          instalments: data.instalments.create.map((plan) => ({
            id: randomUUID(),
            ...plan,
          })),
        };
        posts.push(row);
        return structuredClone(row);
      },
    },
    /** Offers with the nested conversation and first message, like Prisma's. */
    offer: {
      findFirst: async ({ where }: { where: Where; select?: unknown }) => {
        const row = offers.find((o) => matches(o, where));
        return row ? { ...row } : null;
      },
      count: async ({ where }: { where: Where }) =>
        offers.filter((o) => matches(o, where)).length,
      findMany: async ({
        where,
        orderBy,
        skip = 0,
        take,
      }: {
        where: Where;
        orderBy: Order[];
        skip?: number;
        take?: number;
        select?: unknown;
      }) =>
        offers
          .filter((o) => matches(o, where))
          .sort(byOrder<OfferRow>(orderBy))
          .slice(skip, take === undefined ? undefined : skip + take)
          .map((o) => {
            const shopper = users.find((u) => u.id === o.shopperId)!;
            return {
              id: o.id,
              priceAmount: o.priceAmount,
              currency: o.currency,
              status: o.status,
              createdAt: o.createdAt,
              conversation: conversationOf(o.id),
              shopper: {
                id: shopper.id,
                firstName: shopper.firstName,
                lastName: shopper.lastName,
                avatarUrl: shopper.avatarUrl,
              },
            };
          }),
      create: async ({
        data,
      }: {
        data: OfferCreateData;
        include?: unknown;
      }) => {
        const chat = data.conversation.create;
        if (
          !posts.some((p) => p.id === data.postId) ||
          !users.some((u) => u.id === data.shopperId) ||
          !users.some((u) => u.id === chat.buyerId)
        ) {
          throw missingRelation();
        }
        if (
          offers.some(
            (o) => o.postId === data.postId && o.shopperId === data.shopperId,
          )
        ) {
          throw uniqueClash('postId');
        }
        const now = new Date();
        const offer: OfferRow = {
          id: randomUUID(),
          postId: data.postId,
          shopperId: data.shopperId,
          priceAmount: data.priceAmount,
          currency: data.currency ?? 'NGN',
          status: 'PENDING',
          createdAt: now,
          updatedAt: now,
        };
        const conversation: ConversationRow = {
          id: randomUUID(),
          offerId: offer.id,
          postId: chat.postId,
          buyerId: chat.buyerId,
          shopperId: chat.shopperId,
          lastMessageAt: chat.lastMessageAt ?? now,
          createdAt: now,
          updatedAt: now,
        };
        offers.push(offer);
        conversations.push(conversation);
        messages.push({
          id: randomUUID(),
          conversationId: conversation.id,
          senderId: chat.messages.create.senderId,
          body: chat.messages.create.body,
          clientId: null,
          readAt: null,
          createdAt: chat.messages.create.createdAt ?? now,
        });
        return { ...offer, conversation: { id: conversation.id } };
      },
    },
    /**
     * Chats as the chat service asks for them: the user's side filter
     * (`OR` of buyer and shopper, plus `messages.some`), the list's shape with
     * its last message and unread count, and one chat with offer and post.
     */
    conversation: {
      count: async ({ where }: { where: Where }) =>
        conversations.filter(chatMatches(where)).length,
      findMany: async ({
        where,
        orderBy,
        skip = 0,
        take,
        select,
      }: {
        where: Where;
        orderBy: Order[];
        skip?: number;
        take?: number;
        select: {
          _count: { select: { messages: { where: Where } } };
        };
      }) =>
        conversations
          .filter(chatMatches(where))
          .sort(byOrder<ConversationRow>(orderBy))
          .slice(skip, take === undefined ? undefined : skip + take)
          .map((c) => {
            const inChat = messages
              .filter((m) => m.conversationId === c.id)
              .sort(
                byOrder<MessageRow>([{ createdAt: 'desc' }, { id: 'desc' }]),
              );
            const unreadWhere = select._count.select.messages.where;
            return {
              id: c.id,
              buyerId: c.buyerId,
              lastMessageAt: c.lastMessageAt,
              post: postBrief(c.postId),
              buyer: person(c.buyerId),
              shopper: person(c.shopperId),
              messages: inChat.slice(0, 1).map((m) => ({
                id: m.id,
                senderId: m.senderId,
                body: m.body,
                createdAt: m.createdAt,
                _count: { images: imagesOf(m.id).length },
              })),
              _count: {
                messages: inChat.filter((m) => matches(m, unreadWhere)).length,
              },
            };
          }),
      /** Moves a chat's last-message time, as a send does. */
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { lastMessageAt: Date };
        select?: unknown;
      }) => {
        const c = conversations.find((row) => row.id === where.id);
        if (!c) {
          throw new Prisma.PrismaClientKnownRequestError('Record not found', {
            code: 'P2025',
            clientVersion: 'fake',
          });
        }
        c.lastMessageAt = data.lastMessageAt;
        return { id: c.id };
      },
      findFirst: async ({ where }: { where: Where; select?: unknown }) => {
        const c = conversations.find(chatMatches(where));
        if (!c) return null;
        const offer = offers.find((o) => o.id === c.offerId)!;
        return {
          id: c.id,
          buyerId: c.buyerId,
          shopperId: c.shopperId,
          buyer: person(c.buyerId),
          shopper: person(c.shopperId),
          offer: {
            id: offer.id,
            priceAmount: offer.priceAmount,
            currency: offer.currency,
            status: offer.status,
          },
          post: withChildren(posts.find((p) => p.id === c.postId)!),
        };
      },
    },
    /**
     * Messages with their photos, as the message service selects them, and
     * the (sender, clientId) unique rule with Prisma's real P2002.
     */
    message: {
      count: async ({ where }: { where: Where }) =>
        messages.filter((m) => matches(m, where)).length,
      findMany: async ({
        where,
        orderBy,
        skip = 0,
        take,
      }: {
        where: Where;
        orderBy: Order[];
        skip?: number;
        take?: number;
        select?: unknown;
      }) =>
        messages
          .filter((m) => matches(m, where))
          .sort(byOrder<MessageRow>(orderBy))
          .slice(skip, take === undefined ? undefined : skip + take)
          .map(withImages),
      findFirst: async ({ where }: { where: Where; select?: unknown }) => {
        const row = messages.find((m) => matches(m, where));
        return row ? withImages(row) : null;
      },
      create: async ({
        data,
      }: {
        data: {
          conversationId: string;
          senderId: string;
          clientId: string | null;
          body: string | null;
          createdAt?: Date;
          images: {
            create: {
              url: string;
              width: number;
              height: number;
              position: number;
            }[];
          };
        };
        select?: unknown;
      }) => {
        if (!conversations.some((c) => c.id === data.conversationId)) {
          throw missingRelation();
        }
        if (
          data.clientId &&
          messages.some(
            (m) => m.senderId === data.senderId && m.clientId === data.clientId,
          )
        ) {
          throw uniqueClash('clientId');
        }
        const row: MessageRow = {
          id: randomUUID(),
          conversationId: data.conversationId,
          senderId: data.senderId,
          body: data.body,
          clientId: data.clientId,
          readAt: null,
          createdAt: data.createdAt ?? new Date(),
        };
        messages.push(row);
        for (const image of data.images.create) {
          messageImages.push({
            id: randomUUID(),
            messageId: row.id,
            createdAt: row.createdAt,
            ...image,
          });
        }
        return withImages(row);
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Where;
        data: { readAt: Date };
      }) => {
        const hit = messages.filter((m) => matches(m, where));
        for (const m of hit) m.readAt = data.readAt;
        return { count: hit.length };
      },
    },
    user: {
      findFirst: async ({
        where,
        select,
      }: {
        where: Where;
        select?: Record<string, boolean>;
      }) => {
        const row = users.find((u) => matches(u, where));
        return row ? pick(row, select) : null;
      },
      findUnique: async ({
        where,
        select,
      }: {
        where: Where;
        select?: Record<string, boolean>;
      }) => {
        const row = users.find((u) => matches(u, where));
        return row ? pick(row, select) : null;
      },
      create: async ({
        data,
      }: {
        data: Omit<UserRow, 'id' | 'createdAt' | 'updatedAt' | 'goal'> & {
          goal?: 'BUY' | 'EARN';
        };
      }) => {
        for (const field of ['phone', 'email'] as const) {
          if (users.some((u) => u[field] === data[field]))
            throw uniqueClash(field);
        }
        const now = new Date();
        const row: UserRow = {
          goal: 'BUY',
          ...data,
          id: randomUUID(),
          createdAt: now,
          updatedAt: now,
        };
        users.push(row);
        return { ...row };
      },
    },
    refreshToken: {
      create: async ({
        data,
      }: {
        data: Omit<TokenRow, 'id' | 'createdAt'>;
      }) => {
        if (refreshTokens.some((t) => t.tokenHash === data.tokenHash))
          throw uniqueClash('tokenHash');
        const row: TokenRow = {
          ...data,
          id: randomUUID(),
          createdAt: new Date(),
        };
        refreshTokens.push(row);
        return { ...row };
      },
      findUnique: async ({ where }: { where: Where }) => {
        const row = refreshTokens.find((t) => matches(t, where));
        return row ? { ...row } : null;
      },
      /** Deletes and returns one row; P2025 when there is none, like Prisma. */
      delete: async ({ where }: { where: Where }) => {
        const index = refreshTokens.findIndex((t) => matches(t, where));
        if (index === -1) {
          throw new Prisma.PrismaClientKnownRequestError('Record not found', {
            code: 'P2025',
            clientVersion: 'fake',
          });
        }
        return { ...refreshTokens.splice(index, 1)[0] };
      },
      deleteMany: async ({ where }: { where: Where }) => {
        let count = 0;
        for (let i = refreshTokens.length - 1; i >= 0; i--) {
          if (matches(refreshTokens[i], where)) {
            refreshTokens.splice(i, 1);
            count++;
          }
        }
        return { count };
      },
    },
  };
  return client;
}

export type FakePrisma = ReturnType<typeof createFakePrisma>;
