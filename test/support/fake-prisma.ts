import { randomUUID } from 'node:crypto';
import { Prisma } from '../../src/generated/prisma/client.js';

/**
 * An in-memory stand-in for the parts of PrismaService the auth and post code use.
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
  status: 'OPEN' | 'COMPLETED';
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

const matches = (row: object, where: Where): boolean =>
  Object.entries(where).every(([key, value]) =>
    key === 'OR'
      ? (value as Where[]).some((w) => matches(row, w))
      : (row as Record<string, unknown>)[key] === value,
  );

const pick = <T extends object>(row: T, select?: Record<string, boolean>) =>
  select
    ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k as keyof T]]))
    : { ...row };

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

  const client = {
    users,
    refreshTokens,
    posts,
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
        const now = new Date();
        const row: PostRow = {
          id: randomUUID(),
          buyerId: data.buyerId,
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
