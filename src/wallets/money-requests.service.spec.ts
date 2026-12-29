import { ConflictException } from '@nestjs/common';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  fingerprintOf,
  MoneyRequestsService,
} from './money-requests.service.js';

const CLIENT_ID = '7c8e2f5a-1b3d-4e6f-9a0b-2c4d6e8f0a1b';

describe('fingerprintOf', () => {
  it('ignores key order but not values or the action', () => {
    expect(fingerprintOf('TOP_UP', { a: 1, b: 2 })).toBe(
      fingerprintOf('TOP_UP', { b: 2, a: 1 }),
    );
    expect(fingerprintOf('TOP_UP', { a: 1 })).not.toBe(
      fingerprintOf('TOP_UP', { a: 2 }),
    );
    expect(fingerprintOf('TOP_UP', { a: 1 })).not.toBe(
      fingerprintOf('PAY', { a: 1 }),
    );
  });
});

describe('MoneyRequestsService.once', () => {
  let prisma: FakePrisma;
  let service: MoneyRequestsService;
  let userId: string;

  beforeEach(async () => {
    prisma = createFakePrisma();
    service = new MoneyRequestsService(prisma as unknown as PrismaService);
    userId = (
      await prisma.user.create({
        data: {
          firstName: 'Ada',
          lastName: 'Obi',
          email: 'ada@mail.com',
          phone: '+2348031234567',
          passwordHash: 'hash',
          avatarUrl: null,
        },
      })
    ).id;
  });

  it('runs the work once and returns the stored result for a repeat', async () => {
    const work = vi.fn(async () => ({ at: new Date('2026-12-29T10:00:00Z') }));

    const first = await service.once(
      userId,
      CLIENT_ID,
      'TOP_UP',
      { amount: 1 },
      work,
    );
    const repeat = await service.once(
      userId,
      CLIENT_ID,
      'TOP_UP',
      { amount: 1 },
      work,
    );

    expect(work).toHaveBeenCalledTimes(1);
    expect(first.created).toBe(true);
    // The stored copy is JSON, as the response would be.
    expect(repeat).toEqual({
      result: { at: '2026-12-29T10:00:00.000Z' },
      created: false,
    });
    expect(prisma.moneyRequests).toHaveLength(1);
  });

  it('refuses the same clientId for a different request', async () => {
    await service.once(
      userId,
      CLIENT_ID,
      'TOP_UP',
      { amount: 1 },
      async () => ({}),
    );

    await expect(
      service.once(
        userId,
        CLIENT_ID,
        'TOP_UP',
        { amount: 2 },
        async () => ({}),
      ),
    ).rejects.toEqual(new ConflictException('Send the request again.'));
    await expect(
      service.once(userId, CLIENT_ID, 'PAY', { amount: 1 }, async () => ({})),
    ).rejects.toEqual(new ConflictException('Send the request again.'));
  });

  it('saves nothing when the work fails, so a retry can still go through', async () => {
    await expect(
      service.once(userId, CLIENT_ID, 'TOP_UP', { amount: 1 }, async (tx) => {
        await tx.user.create({
          data: {
            firstName: 'Ben',
            lastName: 'Eze',
            email: 'ben@mail.com',
            phone: '+2348039999999',
            passwordHash: 'hash',
            avatarUrl: null,
          },
        });
        throw new ConflictException('Not enough in your wallet.');
      }),
    ).rejects.toThrow('Not enough in your wallet.');
    expect(prisma.users).toHaveLength(1);
    expect(prisma.moneyRequests).toHaveLength(0);

    const retry = await service.once(
      userId,
      CLIENT_ID,
      'TOP_UP',
      { amount: 1 },
      async () => ({ ok: true }),
    );
    expect(retry).toEqual({ result: { ok: true }, created: true });
  });

  it('returns the first result when a copy saved first at the same moment', async () => {
    // The copy's lookup ran before the first one saved, so its insert clashes.
    await service.once(
      userId,
      CLIENT_ID,
      'TOP_UP',
      { amount: 1 },
      async () => ({ n: 1 }),
    );
    vi.spyOn(prisma.moneyRequest, 'findUnique').mockResolvedValueOnce(null);

    const copy = await service.once(
      userId,
      CLIENT_ID,
      'TOP_UP',
      { amount: 1 },
      async () => ({ n: 2 }),
    );

    expect(copy).toEqual({ result: { n: 1 }, created: false });
    expect(prisma.moneyRequests).toHaveLength(1);
  });

  it('returns the first result when a copy saved first and broke a rule this one checks', async () => {
    // As when two identical payments race: the second finds the post taken.
    vi.spyOn(prisma.moneyRequest, 'findUnique').mockResolvedValueOnce(null);
    const first = service.once(
      userId,
      CLIENT_ID,
      'PAY',
      { order: 1 },
      async () => ({ n: 1 }),
    );
    await first;

    const copy = await service.once(
      userId,
      CLIENT_ID,
      'PAY',
      { order: 1 },
      async () => {
        throw new ConflictException('This post already has an order.');
      },
    );

    expect(copy).toEqual({ result: { n: 1 }, created: false });
  });

  it('passes the error on when no copy was saved', async () => {
    await expect(
      service.once(userId, CLIENT_ID, 'PAY', { order: 1 }, async () => {
        throw new ConflictException('This post already has an order.');
      }),
    ).rejects.toEqual(new ConflictException('This post already has an order.'));
  });

  it('keeps clientIds apart per user', async () => {
    const other = await prisma.user.create({
      data: {
        firstName: 'Ben',
        lastName: 'Eze',
        email: 'ben@mail.com',
        phone: '+2348039999999',
        passwordHash: 'hash',
        avatarUrl: null,
      },
    });
    await service.once(
      userId,
      CLIENT_ID,
      'TOP_UP',
      { amount: 1 },
      async () => ({}),
    );
    const theirs = await service.once(
      other.id,
      CLIENT_ID,
      'TOP_UP',
      { amount: 1 },
      async () => ({}),
    );
    expect(theirs.created).toBe(true);
  });
});
