import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import * as accountNumber from './account-number.js';
import { AccountNumberCipher } from './account-number.js';
import { MockPaymentProvider } from './mock-payment.provider.js';
import { MoneyRequestsService } from './money-requests.service.js';
import { WalletsService } from './wallets.service.js';

const CLIENT_ID = '7c8e2f5a-1b3d-4e6f-9a0b-2c4d6e8f0a1b';
const OTHER_CLIENT_ID = '0d6c4b2a-8f7e-4d5c-9b3a-1f2e3d4c5b6a';

describe('WalletsService', () => {
  let prisma: FakePrisma;
  let cipher: AccountNumberCipher;
  let provider: MockPaymentProvider;
  let service: WalletsService;
  let userId: string;

  const makeUser = async (phone: string) =>
    (
      await prisma.user.create({
        data: {
          firstName: 'Ada',
          lastName: 'Obi',
          email: `${phone}@mail.com`,
          phone,
          passwordHash: 'hash',
          avatarUrl: null,
        },
      })
    ).id;

  beforeEach(async () => {
    prisma = createFakePrisma();
    const db = prisma as unknown as PrismaService;
    cipher = new AccountNumberCipher(
      new ConfigService({
        WALLET_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      }),
    );
    provider = new MockPaymentProvider();
    service = new WalletsService(
      db,
      cipher,
      new MoneyRequestsService(db),
      provider,
    );
    userId = await makeUser('+2348031234567');
  });

  describe('getMine', () => {
    it('makes the wallet on first use: ₦0, NGN, a demo account number', async () => {
      const wallet = await service.getMine(userId);

      expect(wallet).toEqual({
        balanceAmount: 0,
        currency: 'NGN',
        maxBalanceAmount: 1_000_000_000,
        account: {
          bankName: 'Shoppa Demo',
          number: expect.stringMatching(/^99\d{8}$/),
        },
      });
      expect(prisma.wallets).toHaveLength(1);
    });

    it('stores the number only encrypted and hashed', async () => {
      const { account } = await service.getMine(userId);
      const row = prisma.wallets[0];

      expect(JSON.stringify(row)).not.toContain(account.number);
      expect(cipher.decrypt(row.accountNumberEnc)).toBe(account.number);
      expect(row.accountNumberHash).toBe(cipher.hash(account.number));
    });

    it('returns the same wallet every time', async () => {
      const first = await service.getMine(userId);
      const again = await service.getMine(userId);
      expect(again).toEqual(first);
      expect(prisma.wallets).toHaveLength(1);
    });

    it('picks another number when one is already taken', async () => {
      const otherId = await makeUser('+2348039999999');
      const spy = vi
        .spyOn(accountNumber, 'newAccountNumber')
        .mockReturnValueOnce('9900000001')
        .mockReturnValueOnce('9900000001')
        .mockReturnValueOnce('9900000002');

      await service.getMine(otherId);
      const mine = await service.getMine(userId);

      expect(mine.account.number).toBe('9900000002');
      expect(prisma.wallets).toHaveLength(2);
      spy.mockRestore();
    });

    it('treats a deleted account as signed out', async () => {
      await expect(
        service.getMine('00000000-0000-4000-8000-000000000000'),
      ).rejects.toEqual(
        new UnauthorizedException(
          'Your session has ended. Please log in again.',
        ),
      );
    });
  });

  describe('topUp', () => {
    it('adds the amount in kobo and writes a history row', async () => {
      const { result, created } = await service.topUp(userId, {
        clientId: CLIENT_ID,
        amount: 20_000,
      });

      expect(created).toBe(true);
      expect(result.wallet.balanceAmount).toBe(2_000_000);
      expect(result.transaction).toMatchObject({
        kind: 'TOP_UP',
        title: 'Wallet top-up',
        amount: 2_000_000,
        balanceAfter: 2_000_000,
        orderId: null,
      });
      expect(prisma.walletTransactions).toHaveLength(1);
    });

    it('counts a repeated clientId once and returns the first result', async () => {
      const first = await service.topUp(userId, {
        clientId: CLIENT_ID,
        amount: 20_000,
      });
      const repeat = await service.topUp(userId, {
        clientId: CLIENT_ID,
        amount: 20_000,
      });

      expect(repeat).toEqual({ result: first.result, created: false });
      expect(prisma.wallets[0].balance).toBe(2_000_000);
      expect(prisma.walletTransactions).toHaveLength(1);
    });

    it('refuses the same clientId with another amount', async () => {
      await service.topUp(userId, { clientId: CLIENT_ID, amount: 20_000 });
      await expect(
        service.topUp(userId, { clientId: CLIENT_ID, amount: 30_000 }),
      ).rejects.toEqual(new ConflictException('Send the request again.'));
      expect(prisma.wallets[0].balance).toBe(2_000_000);
    });

    it('fills the wallet exactly to ₦10,000,000', async () => {
      const { result } = await service.topUp(userId, {
        clientId: CLIENT_ID,
        amount: 10_000_000,
      });
      expect(result.wallet.balanceAmount).toBe(1_000_000_000);
    });

    it('refuses a top-up past the cap and says how much fits', async () => {
      await service.topUp(userId, { clientId: CLIENT_ID, amount: 9_990_000 });

      await expect(
        service.topUp(userId, { clientId: OTHER_CLIENT_ID, amount: 20_000 }),
      ).rejects.toEqual(
        new ConflictException(
          'Your wallet can hold up to ₦10,000,000. You can add up to ₦10,000.',
        ),
      );
      expect(prisma.wallets[0].balance).toBe(999_000_000);
      expect(prisma.walletTransactions).toHaveLength(1);
      expect(prisma.moneyRequests).toHaveLength(1);
    });

    it('says the wallet is full when not even ₦100 fits', async () => {
      await service.topUp(userId, { clientId: CLIENT_ID, amount: 10_000_000 });
      await expect(
        service.topUp(userId, { clientId: OTHER_CLIENT_ID, amount: 100 }),
      ).rejects.toEqual(
        new ConflictException(
          'Your wallet is full. It can hold up to ₦10,000,000.',
        ),
      );
    });

    it('keeps nothing when the charge fails', async () => {
      vi.spyOn(provider, 'charge').mockRejectedValueOnce(new Error('declined'));

      await expect(
        service.topUp(userId, { clientId: CLIENT_ID, amount: 20_000 }),
      ).rejects.toThrow('declined');
      expect(prisma.wallets[0].balance).toBe(0);
      expect(prisma.walletTransactions).toHaveLength(0);
      expect(prisma.moneyRequests).toHaveLength(0);
    });
  });

  describe('debit', () => {
    it('takes the total in one go, one history row per entry', async () => {
      await service.topUp(userId, { clientId: CLIENT_ID, amount: 50_000 });
      const walletId = prisma.wallets[0].id;

      const rows = await prisma.$transaction((tx) =>
        service.debit(tx as never, walletId, [
          { kind: 'PAYMENT', amount: 1_000_000, title: 'Grocery · 1st of 3' },
          { kind: 'PAYMENT', amount: 1_500_000, title: 'Grocery · 2nd of 3' },
        ]),
      );

      expect(rows.map((r) => [r.amount, r.balanceAfter])).toEqual([
        [-1_000_000, 4_000_000],
        [-1_500_000, 2_500_000],
      ]);
      expect(prisma.wallets[0].balance).toBe(2_500_000);
    });

    it('refuses more than the balance with the shortfall, and changes nothing', async () => {
      await service.topUp(userId, { clientId: CLIENT_ID, amount: 100 });
      const walletId = prisma.wallets[0].id;

      const error = await prisma
        .$transaction((tx) =>
          service.debit(tx as never, walletId, [
            { kind: 'PAYMENT', amount: 25_000, title: 'Grocery' },
          ]),
        )
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toEqual({
        statusCode: 409,
        error: 'Conflict',
        message: 'Not enough in your wallet.',
        shortfallAmount: 15_000,
      });
      expect(prisma.wallets[0].balance).toBe(10_000);
      expect(prisma.walletTransactions).toHaveLength(1);
    });
  });

  describe('listTransactions', () => {
    it("lists only the caller's rows, newest first, a page at a time", async () => {
      const otherId = await makeUser('+2348039999999');
      await service.topUp(otherId, { clientId: CLIENT_ID, amount: 999 });
      const ids = [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        '33333333-3333-4333-8333-333333333333',
      ];
      vi.useFakeTimers();
      for (const [i, clientId] of ids.entries()) {
        vi.setSystemTime(new Date(Date.UTC(2026, 11, 29, 10, i)));
        await service.topUp(userId, { clientId, amount: 100 * (i + 1) });
      }
      vi.useRealTimers();

      const page1 = await service.listTransactions(userId, {
        page: 1,
        limit: 2,
      });
      const page2 = await service.listTransactions(userId, {
        page: 2,
        limit: 2,
      });

      expect(page1.transactions.map((t) => t.amount)).toEqual([30_000, 20_000]);
      expect(page2.transactions.map((t) => t.amount)).toEqual([10_000]);
      expect(page1).toMatchObject({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
    });
  });
});
