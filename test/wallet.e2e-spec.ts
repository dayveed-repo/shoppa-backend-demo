import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { createE2eApp, emptyTables } from './e2e-support/e2e-app.js';

/**
 * Critical money flows (prompts/06-wallet-payments.md), with the real app on
 * real Postgres (the throwaway database): paying an offer in instalments and
 * confirming delivery, two payments at the same moment, the same request
 * sent twice, and money never created or lost.
 */
const CODE = '123456'; // OTP_CODE in test/setup-env.ts

/** These flows make many requests to a far-away database: more time than usual. */
const SLOW = { timeout: 180_000 };

const uuid = (n: number) =>
  `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;

describe('Wallet and payments (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createE2eApp());
  });

  beforeEach(async () => {
    await emptyTables(prisma);
  });

  afterAll(async () => {
    await app.close();
  });

  const api = () => request(app.getHttpServer());

  /** Signs someone up through the real routes; returns the Authorization header. */
  async function signUp(n: number, goal?: 'EARN'): Promise<string> {
    const phone = `0803123460${n}`;
    await api().post('/auth/otp/request').send({ phone }).expect(200);
    const verified = await api()
      .post('/auth/otp/verify')
      .send({ phone, code: CODE })
      .expect(200);
    const req = api()
      .post('/auth/register')
      .field('signupToken', verified.body.signupToken)
      .field('firstName', `Person${n}`)
      .field('lastName', 'Test')
      .field('email', `person${n}@mail.com`)
      .field('password', 'Password1');
    const res = await (goal ? req.field('goal', goal) : req).expect(201);
    return `Bearer ${res.body.accessToken}`;
  }

  async function makePost(
    auth: string,
    paymentType: 'FULL' | 'THREE_INSTALMENTS',
  ): Promise<string> {
    const res = await api()
      .post('/posts')
      .set('Authorization', auth)
      .send({
        category: 'Grocery (food stuffs)',
        note: 'Pick firm, ripe ones.',
        budget: 50_000,
        paymentType,
        deliveryAddress: 'National Theatre, Iganmu, Lagos',
        items: [{ name: 'Tomatoes' }],
      })
      .expect(201);
    return res.body.post.id;
  }

  /** The shopper's offer on the post; returns its chat id. */
  async function offer(
    auth: string,
    postId: string,
    price: number,
  ): Promise<string> {
    const res = await api()
      .post(`/posts/${postId}/offers`)
      .set('Authorization', auth)
      .send({ price, message: 'I can get these today.' })
      .expect(201);
    return res.body.offer.conversationId;
  }

  const topUp = (auth: string, clientId: string, amount: number) =>
    api()
      .post('/me/wallet/top-ups')
      .set('Authorization', auth)
      .send({ clientId, amount });

  const payOffer = (
    auth: string,
    chatId: string,
    clientId: string,
    count = 1,
  ) =>
    api()
      .post(`/me/conversations/${chatId}/order`)
      .set('Authorization', auth)
      .send({ clientId, count });

  const balanceOf = async (auth: string): Promise<number> =>
    (await api().get('/me/wallet').set('Authorization', auth).expect(200)).body
      .wallet.balanceAmount;

  /**
   * Nothing created or lost: what's in every wallet plus what orders hold
   * equals everything topped up. Read straight from Postgres.
   */
  async function expectMoneyAddsUp(): Promise<void> {
    const [wallets, held, toppedUp] = await Promise.all([
      prisma.wallet.aggregate({ _sum: { balance: true } }),
      prisma.order.aggregate({ _sum: { heldAmount: true } }),
      prisma.walletTransaction.aggregate({
        where: { kind: 'TOP_UP' },
        _sum: { amount: true },
      }),
    ]);
    expect((wallets._sum.balance ?? 0) + (held._sum.heldAmount ?? 0)).toBe(
      toppedUp._sum.amount ?? 0,
    );
  }

  it(
    'pays an offer in 3, pays the 2nd, then pays the rest and confirms: the shopper gets the full price',
    SLOW,
    async () => {
      const buyer = await signUp(1);
      const adamu = await signUp(2, 'EARN');
      const kemi = await signUp(3, 'EARN');
      const postId = await makePost(buyer, 'THREE_INSTALMENTS');
      const adamuChat = await offer(adamu, postId, 50_000);
      const kemiChat = await offer(kemi, postId, 48_000);

      await topUp(buyer, uuid(1), 60_000).expect(201);
      await expectMoneyAddsUp();

      // 1st payment: the order is made, Kemi's offer is declined.
      const paid = await payOffer(buyer, adamuChat, uuid(2)).expect(201);
      const orderId: string = paid.body.order.id;
      expect(paid.body.order).toMatchObject({
        heldAmount: 1_666_666,
        leftAmount: 3_333_334,
      });
      await expectMoneyAddsUp();

      const kemiSees = await api()
        .get(`/me/conversations/${kemiChat}`)
        .set('Authorization', kemi)
        .expect(200);
      expect(kemiSees.body.conversation.offer.status).toBe('DECLINED');
      const closed = await api()
        .post(`/me/conversations/${kemiChat}/messages`)
        .set('Authorization', kemi)
        .send({ clientId: uuid(3), body: 'Still available?', images: [] })
        .expect(403);
      expect(closed.body.message).toBe(
        'This offer was declined, so the chat is closed.',
      );

      // 2nd payment, early.
      const second = await api()
        .post(`/me/orders/${orderId}/payments`)
        .set('Authorization', buyer)
        .send({ clientId: uuid(4), count: 1 })
        .expect(201);
      expect(second.body.order.heldAmount).toBe(3_333_332);
      await expectMoneyAddsUp();

      // Pay the rest and confirm.
      const done = await api()
        .post(`/me/orders/${orderId}/confirm`)
        .set('Authorization', buyer)
        .send({ clientId: uuid(5) })
        .expect(200);
      expect(done.body.order).toMatchObject({
        status: 'COMPLETED',
        heldAmount: 0,
        paidAmount: 5_000_000,
        leftAmount: 0,
      });
      await expectMoneyAddsUp();

      expect(await balanceOf(adamu)).toBe(5_000_000);
      expect(await balanceOf(buyer)).toBe(6_000_000 - 5_000_000);
      expect(await balanceOf(kemi)).toBe(0);

      // What Postgres holds.
      const order = await prisma.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { offer: true, post: true, payments: true },
      });
      expect(order.status).toBe('COMPLETED');
      expect(order.offer.status).toBe('COMPLETED');
      expect(order.post.status).toBe('COMPLETED');
      expect(order.payments.every((p) => p.paidAt !== null)).toBe(true);
      expect(order.payments.reduce((sum, p) => sum + p.amount, 0)).toBe(
        5_000_000,
      );
    },
  );

  it(
    'two payments at the same moment that the balance covers once: one goes through, the other is refused',
    SLOW,
    async () => {
      const buyer = await signUp(1);
      const shopper = await signUp(2, 'EARN');
      const chatA = await offer(shopper, await makePost(buyer, 'FULL'), 30_000);
      const chatB = await offer(shopper, await makePost(buyer, 'FULL'), 30_000);
      await topUp(buyer, uuid(1), 40_000).expect(201);

      const [a, b] = await Promise.all([
        payOffer(buyer, chatA, uuid(2)),
        payOffer(buyer, chatB, uuid(3)),
      ]);

      expect([a.status, b.status].sort((x, y) => x - y)).toEqual([201, 409]);
      const refused = a.status === 409 ? a : b;
      expect(refused.body).toMatchObject({
        message: 'Not enough in your wallet.',
        shortfallAmount: 2_000_000,
      });
      expect(await balanceOf(buyer)).toBe(1_000_000);
      expect(await prisma.order.count()).toBe(1);
      await expectMoneyAddsUp();
    },
  );

  it(
    'the same top-up and the same payment sent twice at once count once and answer the same',
    SLOW,
    async () => {
      const buyer = await signUp(1);
      const shopper = await signUp(2, 'EARN');
      const chat = await offer(shopper, await makePost(buyer, 'FULL'), 30_000);

      const ups = await Promise.all([
        topUp(buyer, uuid(1), 40_000),
        topUp(buyer, uuid(1), 40_000),
      ]);
      expect(ups.map((r) => r.status).sort((x, y) => x - y)).toEqual([
        200, 201,
      ]);
      expect(ups[0].body).toEqual(ups[1].body);
      expect(await balanceOf(buyer)).toBe(4_000_000);

      const pays = await Promise.all([
        payOffer(buyer, chat, uuid(2)),
        payOffer(buyer, chat, uuid(2)),
      ]);
      expect(pays.map((r) => r.status).sort((x, y) => x - y)).toEqual([
        200, 201,
      ]);
      expect(pays[0].body).toEqual(pays[1].body);
      expect(await balanceOf(buyer)).toBe(1_000_000);
      expect(await prisma.order.count()).toBe(1);
      expect(await prisma.walletTransaction.count()).toBe(2);
      await expectMoneyAddsUp();

      // The same clientId with a different request is refused.
      const reused = await topUp(buyer, uuid(1), 500).expect(409);
      expect(reused.body.message).toBe('Send the request again.');
    },
  );
});
