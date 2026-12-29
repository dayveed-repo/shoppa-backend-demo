import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Mock } from 'vitest';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import { seedOffer, seedPost, seedUser } from '../../test/support/seed.js';
import {
  ChatEventsService,
  type ChatEventSink,
} from '../conversations/chat-events.service.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AccountNumberCipher } from '../wallets/account-number.js';
import { MockPaymentProvider } from '../wallets/mock-payment.provider.js';
import { MoneyRequestsService } from '../wallets/money-requests.service.js';
import { WalletsService } from '../wallets/wallets.service.js';
import {
  NOTHING_LEFT,
  OFFER_DECLINED,
  ONLY_BUYER_CONFIRMS,
  ONLY_BUYER_PAYS,
  ONLY_BUYER_PAYS_ORDER,
  ORDER_COMPLETE,
  ORDER_NOT_FOUND,
  OrdersService,
  POST_HAS_ORDER,
  SHOPPER_WALLET_FULL,
} from './orders.service.js';

const id = (n: number) =>
  `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;

describe('OrdersService', () => {
  let prisma: FakePrisma;
  let wallets: WalletsService;
  let service: OrdersService;
  let sink: Mock<ChatEventSink>;
  let buyer: string;
  let shopperA: string;
  let shopperB: string;
  let outsider: string;
  let postId: string;
  let chatA: string;
  let chatB: string;
  let offerA: string;
  let offerB: string;

  async function setUp(
    paymentType: 'FULL' | 'TWO_INSTALMENTS' | 'THREE_INSTALMENTS',
  ) {
    postId = await seedPost(prisma, buyer, paymentType);
    ({ offerId: offerA, conversationId: chatA } = await seedOffer(
      prisma,
      postId,
      buyer,
      shopperA,
    ));
    ({ offerId: offerB, conversationId: chatB } = await seedOffer(
      prisma,
      postId,
      buyer,
      shopperB,
      4_800_000,
    ));
  }

  const topUp = (naira: number, clientId = id(900)) =>
    wallets.topUp(buyer, { clientId, amount: naira });

  const balance = (userId: string) =>
    prisma.wallets.find((w) => w.userId === userId)?.balance ?? 0;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-29T10:00:00Z'));
    prisma = createFakePrisma();
    const db = prisma as unknown as PrismaService;
    const moneyRequests = new MoneyRequestsService(db);
    wallets = new WalletsService(
      db,
      new AccountNumberCipher(
        new ConfigService({
          WALLET_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
        }),
      ),
      moneyRequests,
      new MockPaymentProvider(),
    );
    const events = new ChatEventsService();
    sink = vi.fn();
    events.attach(sink);
    service = new OrdersService(db, wallets, moneyRequests, events);
    buyer = await seedUser(prisma, '+2348031234567', 'Ada', 'Obi');
    shopperA = await seedUser(prisma, '+2348032222222', 'Tunde', 'Bello');
    shopperB = await seedUser(prisma, '+2348033333333', 'Kemi', 'Ade');
    outsider = await seedUser(prisma, '+2348034444444', 'Sam', 'Eze');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('payOffer', () => {
    beforeEach(() => setUp('THREE_INSTALMENTS'));

    it('makes the order with 3 weekly payments and pays the 1st', async () => {
      await topUp(20_000);

      const { result, created } = await service.payOffer(buyer, chatA, {
        clientId: id(1),
        count: 1,
      });

      expect(created).toBe(true);
      expect(result.order).toMatchObject({
        postId,
        offerId: offerA,
        conversationId: chatA,
        status: 'ACTIVE',
        priceAmount: 5_000_000,
        paymentType: 'THREE_INSTALMENTS',
        heldAmount: 1_666_666,
        paidAmount: 1_666_666,
        leftAmount: 3_333_334,
        payments: [
          {
            position: 1,
            amount: 1_666_666,
            dueOn: '2026-12-29',
            paidAt: '2026-12-29T10:00:00.000Z',
          },
          { position: 2, amount: 1_666_666, dueOn: '2027-01-05', paidAt: null },
          { position: 3, amount: 1_666_668, dueOn: '2027-01-12', paidAt: null },
        ],
      });
      expect(result.wallet.balanceAmount).toBe(2_000_000 - 1_666_666);
      expect(balance(buyer)).toBe(333_334);
    });

    it('writes a history row named after the payment', async () => {
      await topUp(20_000);
      const { result } = await service.payOffer(buyer, chatA, {
        clientId: id(1),
        count: 1,
      });

      const row = prisma.walletTransactions.find((t) => t.kind === 'PAYMENT');
      expect(row).toMatchObject({
        amount: -1_666_666,
        balanceAfter: 333_334,
        title: 'Grocery (food stuffs) · 1st of 3',
        orderId: result.order.id,
      });
    });

    it('moves the post and this offer to in progress and declines the others, together', async () => {
      await topUp(20_000);
      await service.payOffer(buyer, chatA, { clientId: id(1), count: 1 });

      expect(prisma.posts.find((p) => p.id === postId)!.status).toBe(
        'IN_PROGRESS',
      );
      expect(prisma.offers.find((o) => o.id === offerA)!.status).toBe(
        'IN_PROGRESS',
      );
      expect(prisma.offers.find((o) => o.id === offerB)!.status).toBe(
        'DECLINED',
      );
    });

    it('pays several at once, in order, one history row each', async () => {
      await topUp(50_000);
      const { result } = await service.payOffer(buyer, chatA, {
        clientId: id(1),
        count: 2,
      });

      expect(result.order.paidAmount).toBe(3_333_332);
      expect(result.order.payments.map((p) => p.paidAt !== null)).toEqual([
        true,
        true,
        false,
      ]);
      expect(
        prisma.walletTransactions
          .filter((t) => t.kind === 'PAYMENT')
          .map((t) => [t.title, t.balanceAfter]),
      ).toEqual([
        ['Grocery (food stuffs) · 1st of 3', 5_000_000 - 1_666_666],
        ['Grocery (food stuffs) · 2nd of 3', 5_000_000 - 3_333_332],
      ]);
    });

    it('refuses more payments than the post chose', async () => {
      await topUp(50_000);
      const chat2 = await seedOffer(
        prisma,
        await seedPost(prisma, buyer, 'TWO_INSTALMENTS'),
        buyer,
        shopperA,
      );
      await expect(
        service.payOffer(buyer, chat2.conversationId, {
          clientId: id(1),
          count: 3,
        }),
      ).rejects.toEqual(
        new BadRequestException('Choose between 1 and 2 payments.'),
      );
    });

    it('refuses with the shortfall when the wallet is short, and changes nothing', async () => {
      await topUp(10_000);

      const error = await service
        .payOffer(buyer, chatA, { clientId: id(1), count: 1 })
        .catch((e: unknown) => e);

      expect((error as ConflictException).getResponse()).toMatchObject({
        message: 'Not enough in your wallet.',
        shortfallAmount: 666_666,
      });
      expect(prisma.orders).toHaveLength(0);
      expect(prisma.orderPayments).toHaveLength(0);
      expect(prisma.posts.find((p) => p.id === postId)!.status).toBe('OPEN');
      expect(prisma.offers.map((o) => o.status)).toEqual([
        'PENDING',
        'PENDING',
      ]);
      expect(balance(buyer)).toBe(1_000_000);
      expect(prisma.moneyRequests).toHaveLength(1); // only the top-up
      expect(sink).not.toHaveBeenCalled();
    });

    it('counts a repeated clientId once and returns the first result', async () => {
      await topUp(50_000);
      const first = await service.payOffer(buyer, chatA, {
        clientId: id(1),
        count: 1,
      });
      sink.mockClear();

      const repeat = await service.payOffer(buyer, chatA, {
        clientId: id(1),
        count: 1,
      });

      expect(repeat).toEqual({ result: first.result, created: false });
      expect(prisma.orders).toHaveLength(1);
      expect(balance(buyer)).toBe(5_000_000 - 1_666_666);
      expect(sink).not.toHaveBeenCalled();
    });

    it('refuses a second order for the post, and the declined offer', async () => {
      await topUp(50_000);
      await service.payOffer(buyer, chatA, { clientId: id(1), count: 1 });

      await expect(
        service.payOffer(buyer, chatA, { clientId: id(2), count: 1 }),
      ).rejects.toEqual(new ConflictException(POST_HAS_ORDER));
      await expect(
        service.payOffer(buyer, chatB, { clientId: id(3), count: 1 }),
      ).rejects.toEqual(new ConflictException(OFFER_DECLINED));
      expect(prisma.orders).toHaveLength(1);
    });

    it('lets only the buyer pay; others get 404', async () => {
      await expect(
        service.payOffer(shopperA, chatA, { clientId: id(1), count: 1 }),
      ).rejects.toEqual(new ForbiddenException(ONLY_BUYER_PAYS));
      await expect(
        service.payOffer(outsider, chatA, { clientId: id(1), count: 1 }),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.payOffer(buyer, 'not-a-uuid', { clientId: id(1), count: 1 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('tells both people in the chat the order changed', async () => {
      await topUp(20_000);
      const { result } = await service.payOffer(buyer, chatA, {
        clientId: id(1),
        count: 1,
      });

      expect(sink.mock.calls).toEqual([
        [
          buyer,
          'order:updated',
          { conversationId: chatA, order: result.order },
        ],
        [
          shopperA,
          'order:updated',
          { conversationId: chatA, order: result.order },
        ],
      ]);
    });

    it('shows the order on the chat for both people', async () => {
      const chats = new ConversationsService(
        prisma as unknown as PrismaService,
      );
      expect((await chats.findMine(buyer, chatA)).order).toBeNull();

      await topUp(20_000);
      const { result } = await service.payOffer(buyer, chatA, {
        clientId: id(1),
        count: 1,
      });

      expect((await chats.findMine(buyer, chatA)).order).toEqual(result.order);
      expect((await chats.findMine(shopperA, chatA)).order).toEqual(
        result.order,
      );
      expect((await chats.findMine(shopperB, chatB)).offer.status).toBe(
        'DECLINED',
      );
    });
  });

  describe('payOffer, full payment', () => {
    beforeEach(() => setUp('FULL'));

    it('is one payment titled with the category', async () => {
      await topUp(50_000);
      const { result } = await service.payOffer(buyer, chatA, {
        clientId: id(1),
        count: 1,
      });

      expect(result.order.payments).toEqual([
        {
          position: 1,
          amount: 5_000_000,
          dueOn: '2026-12-29',
          paidAt: '2026-12-29T10:00:00.000Z',
        },
      ]);
      expect(result.order.leftAmount).toBe(0);
      expect(prisma.walletTransactions.at(-1)!.title).toBe(
        'Grocery (food stuffs)',
      );
    });

    it('refuses 2 payments', async () => {
      await expect(
        service.payOffer(buyer, chatA, { clientId: id(1), count: 2 }),
      ).rejects.toEqual(
        new BadRequestException('This offer is paid in one payment.'),
      );
    });
  });

  describe('findMine', () => {
    beforeEach(() => setUp('TWO_INSTALMENTS'));

    it('shows the order to its buyer and shopper only', async () => {
      await topUp(50_000);
      const { result } = await service.payOffer(buyer, chatA, {
        clientId: id(1),
        count: 1,
      });

      expect(await service.findMine(buyer, result.order.id)).toEqual(
        result.order,
      );
      expect(await service.findMine(shopperA, result.order.id)).toEqual(
        result.order,
      );
      await expect(service.findMine(shopperB, result.order.id)).rejects.toEqual(
        new NotFoundException(ORDER_NOT_FOUND),
      );
      await expect(service.findMine(buyer, 'nope')).rejects.toEqual(
        new NotFoundException(ORDER_NOT_FOUND),
      );
    });
  });

  describe('payNext', () => {
    let orderId: string;

    beforeEach(async () => {
      await setUp('THREE_INSTALMENTS');
      await topUp(20_000);
      ({
        result: {
          order: { id: orderId },
        },
      } = await service.payOffer(buyer, chatA, { clientId: id(1), count: 1 }));
      sink.mockClear();
    });

    it('pays the next payment in order, early', async () => {
      await topUp(20_000, id(901));
      const { result, created } = await service.payNext(buyer, orderId, {
        clientId: id(2),
        count: 1,
      });

      expect(created).toBe(true);
      expect(result.order.payments.map((p) => p.paidAt !== null)).toEqual([
        true,
        true,
        false,
      ]);
      expect(result.order.heldAmount).toBe(3_333_332);
      expect(prisma.walletTransactions.at(-1)!.title).toBe(
        'Grocery (food stuffs) · 2nd of 3',
      );
      expect(sink).toHaveBeenCalledTimes(2);
    });

    it('pays the last two together', async () => {
      await topUp(40_000, id(901));
      const { result } = await service.payNext(buyer, orderId, {
        clientId: id(2),
        count: 2,
      });
      expect(result.order.leftAmount).toBe(0);
      expect(result.order.heldAmount).toBe(5_000_000);
      expect(result.order.status).toBe('ACTIVE');
    });

    it('refuses more than is left, then nothing left at all', async () => {
      await expect(
        service.payNext(buyer, orderId, { clientId: id(2), count: 3 }),
      ).rejects.toEqual(
        new BadRequestException('You can pay up to 2 more payments.'),
      );

      await topUp(40_000, id(901));
      await service.payNext(buyer, orderId, { clientId: id(3), count: 2 });
      await expect(
        service.payNext(buyer, orderId, { clientId: id(4), count: 1 }),
      ).rejects.toEqual(new ConflictException(NOTHING_LEFT));
    });

    it('counts a repeat once', async () => {
      await topUp(20_000, id(901));
      const first = await service.payNext(buyer, orderId, {
        clientId: id(2),
        count: 1,
      });
      const repeat = await service.payNext(buyer, orderId, {
        clientId: id(2),
        count: 1,
      });
      expect(repeat).toEqual({ result: first.result, created: false });
      expect(prisma.orders[0].heldAmount).toBe(3_333_332);
    });

    it('refuses with the shortfall and changes nothing', async () => {
      const error = await service
        .payNext(buyer, orderId, { clientId: id(2), count: 1 })
        .catch((e: unknown) => e);
      expect((error as ConflictException).getResponse()).toMatchObject({
        shortfallAmount: 1_666_666 - 333_334,
      });
      expect(prisma.orders[0].heldAmount).toBe(1_666_666);
      expect(prisma.orderPayments.filter((p) => p.paidAt)).toHaveLength(1);
    });

    it('lets only the buyer pay; others get 404', async () => {
      await expect(
        service.payNext(shopperA, orderId, { clientId: id(2), count: 1 }),
      ).rejects.toEqual(new ForbiddenException(ONLY_BUYER_PAYS_ORDER));
      await expect(
        service.payNext(shopperB, orderId, { clientId: id(2), count: 1 }),
      ).rejects.toEqual(new NotFoundException(ORDER_NOT_FOUND));
    });
  });

  describe('confirm', () => {
    let orderId: string;

    beforeEach(async () => {
      await setUp('THREE_INSTALMENTS');
      await topUp(20_000);
      ({
        result: {
          order: { id: orderId },
        },
      } = await service.payOffer(buyer, chatA, { clientId: id(1), count: 1 }));
      sink.mockClear();
    });

    it('pays the rest, pays the shopper the full price and completes everything', async () => {
      await topUp(40_000, id(901));
      const { result } = await service.confirm(buyer, orderId, {
        clientId: id(2),
      });

      expect(result.order).toMatchObject({
        status: 'COMPLETED',
        heldAmount: 0,
        paidAmount: 5_000_000,
        leftAmount: 0,
        completedAt: '2026-12-29T10:00:00.000Z',
      });
      expect(balance(shopperA)).toBe(5_000_000);
      expect(balance(buyer)).toBe(6_000_000 - 5_000_000);
      expect(result.wallet.balanceAmount).toBe(1_000_000);
      expect(prisma.posts.find((p) => p.id === postId)!.status).toBe(
        'COMPLETED',
      );
      expect(prisma.offers.find((o) => o.id === offerA)!.status).toBe(
        'COMPLETED',
      );
      expect(prisma.offers.find((o) => o.id === offerB)!.status).toBe(
        'DECLINED',
      );
    });

    it("writes the buyer's payments and the shopper's payout to history", async () => {
      await topUp(40_000, id(901));
      await service.confirm(buyer, orderId, { clientId: id(2) });

      const shopperWallet = prisma.wallets.find((w) => w.userId === shopperA)!;
      expect(
        prisma.walletTransactions
          .filter((t) => t.walletId === shopperWallet.id)
          .map((t) => [t.kind, t.title, t.amount, t.balanceAfter]),
      ).toEqual([
        ['PAYOUT', 'Grocery (food stuffs) · payout', 5_000_000, 5_000_000],
      ]);
      expect(
        prisma.walletTransactions
          .filter((t) => t.kind === 'PAYMENT')
          .map((t) => t.title),
      ).toEqual([
        'Grocery (food stuffs) · 1st of 3',
        'Grocery (food stuffs) · 2nd of 3',
        'Grocery (food stuffs) · 3rd of 3',
      ]);
    });

    it('needs nothing more when everything is paid', async () => {
      await topUp(40_000, id(901));
      await service.payNext(buyer, orderId, { clientId: id(2), count: 2 });
      const before = balance(buyer);

      await service.confirm(buyer, orderId, { clientId: id(3) });

      expect(balance(buyer)).toBe(before);
      expect(balance(shopperA)).toBe(5_000_000);
    });

    it("refuses with the shortfall when the buyer can't pay the rest, and completes nothing", async () => {
      const error = await service
        .confirm(buyer, orderId, { clientId: id(2) })
        .catch((e: unknown) => e);

      expect((error as ConflictException).getResponse()).toMatchObject({
        message: 'Not enough in your wallet.',
        shortfallAmount: 3_333_334 - 333_334,
      });
      expect(prisma.orders[0]).toMatchObject({
        status: 'ACTIVE',
        heldAmount: 1_666_666,
      });
      expect(balance(shopperA)).toBe(0);
      expect(prisma.offers.find((o) => o.id === offerA)!.status).toBe(
        'IN_PROGRESS',
      );
    });

    it("refuses when the shopper's wallet can't take the payout", async () => {
      await topUp(40_000, id(901));
      await wallets.topUp(shopperA, { clientId: id(902), amount: 9_990_000 });

      await expect(
        service.confirm(buyer, orderId, { clientId: id(2) }),
      ).rejects.toEqual(new ConflictException(SHOPPER_WALLET_FULL));
      expect(prisma.orders[0].status).toBe('ACTIVE');
      expect(balance(buyer)).toBe(6_000_000 - 1_666_666);
    });

    it('counts a repeat once, and refuses anything more once complete', async () => {
      await topUp(40_000, id(901));
      const first = await service.confirm(buyer, orderId, { clientId: id(2) });
      const repeat = await service.confirm(buyer, orderId, { clientId: id(2) });

      expect(repeat).toEqual({ result: first.result, created: false });
      expect(balance(shopperA)).toBe(5_000_000);
      await expect(
        service.confirm(buyer, orderId, { clientId: id(3) }),
      ).rejects.toEqual(new ConflictException(ORDER_COMPLETE));
      await expect(
        service.payNext(buyer, orderId, { clientId: id(4), count: 1 }),
      ).rejects.toEqual(new ConflictException(ORDER_COMPLETE));
    });

    it('lets only the buyer confirm', async () => {
      await expect(
        service.confirm(shopperA, orderId, { clientId: id(2) }),
      ).rejects.toEqual(new ForbiddenException(ONLY_BUYER_CONFIRMS));
    });

    it('tells both people', async () => {
      await topUp(40_000, id(901));
      await service.confirm(buyer, orderId, { clientId: id(2) });
      expect(sink.mock.calls.map(([who, event]) => [who, event])).toEqual([
        [buyer, 'order:updated'],
        [shopperA, 'order:updated'],
      ]);
    });
  });
});
