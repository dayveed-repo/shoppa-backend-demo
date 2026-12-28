import { randomUUID } from 'node:crypto';
import { Prisma } from '../../src/generated/prisma/client.js';

/**
 * An in-memory stand-in for the parts of PrismaService the auth code uses.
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

type Where = Record<string, unknown>;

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

  const client = {
    users,
    refreshTokens,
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
          goal?: 'BUY';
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
