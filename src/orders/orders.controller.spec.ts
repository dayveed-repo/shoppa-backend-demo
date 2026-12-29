import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import { seedOffer, seedPost, seedUser } from '../../test/support/seed.js';
import { AppModule } from '../app.module.js';
import { TokenService } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const uuid = (n: number) =>
  `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;

/** Paying an offer and reading an order over HTTP, with the real guards and pipes. */
describe('Order routes (HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;
  let tokens: TokenService;
  let buyer: string;
  let shopper: string;
  let outsider: string;
  let chatId: string;

  const headers = new Map<string, string>();
  const auth = (userId: string) => headers.get(userId)!;
  const server = () => request(app.getHttpServer());
  const pay = (userId: string, body: object, chat = chatId) =>
    server()
      .post(`/me/conversations/${chat}/order`)
      .set('Authorization', auth(userId))
      .send(body);
  const topUp = (naira: number) =>
    server()
      .post('/me/wallet/top-ups')
      .set('Authorization', auth(buyer))
      .send({ clientId: uuid(900), amount: naira })
      .expect(201);

  beforeEach(async () => {
    prisma = createFakePrisma();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    tokens = moduleRef.get(TokenService);
    buyer = await seedUser(prisma, '+2348031234567');
    shopper = await seedUser(prisma, '+2348032222222', 'Tunde', 'Bello');
    outsider = await seedUser(prisma, '+2348034444444', 'Sam', 'Eze');
    for (const userId of [buyer, shopper, outsider]) {
      headers.set(userId, `Bearer ${(await tokens.issue(userId)).accessToken}`);
    }
    const postId = await seedPost(prisma, buyer, 'TWO_INSTALMENTS');
    ({ conversationId: chatId } = await seedOffer(
      prisma,
      postId,
      buyer,
      shopper,
    ));
  });

  afterEach(async () => {
    await app.close();
  });

  it('needs a signed-in user', async () => {
    await server()
      .post(`/me/conversations/${chatId}/order`)
      .send({ clientId: uuid(1), count: 1 })
      .expect(401);
    await server()
      .get(`/me/orders/${uuid(1)}`)
      .expect(401);
  });

  it('pays the offer: 201 with the order and wallet, then 200 for a repeat', async () => {
    await topUp(50_000);

    const first = await pay(buyer, { clientId: uuid(1), count: 1 }).expect(201);
    const repeat = await pay(buyer, { clientId: uuid(1), count: 1 }).expect(
      200,
    );

    expect(repeat.body).toEqual(first.body);
    expect(first.body.order).toMatchObject({
      conversationId: chatId,
      heldAmount: 2_500_000,
      leftAmount: 2_500_000,
    });
    expect(first.body.wallet.balanceAmount).toBe(2_500_000);
  });

  it('answers 400 for a bad count or clientId', async () => {
    const res = await pay(buyer, { clientId: 'x', count: 4 }).expect(400);
    expect(res.body.fields).toEqual({
      clientId: 'Send the request again.',
      count: 'Choose between 1 and 3 payments.',
    });
    const over = await pay(buyer, { clientId: uuid(1), count: 3 }).expect(400);
    expect(over.body.message).toBe('Choose between 1 and 2 payments.');
  });

  it('answers 409 with the shortfall when the wallet is short', async () => {
    const res = await pay(buyer, { clientId: uuid(1), count: 1 }).expect(409);
    expect(res.body).toMatchObject({
      message: 'Not enough in your wallet.',
      shortfallAmount: 2_500_000,
    });
  });

  it('answers 403 for the shopper and 404 for anyone else', async () => {
    const res = await pay(shopper, { clientId: uuid(1), count: 1 }).expect(403);
    expect(res.body.message).toBe('Only the buyer can pay for this offer.');
    await pay(outsider, { clientId: uuid(1), count: 1 }).expect(404);
  });

  it('GET /me/orders/:id shows the order to its buyer and shopper only', async () => {
    await topUp(50_000);
    const { body } = await pay(buyer, { clientId: uuid(1), count: 1 }).expect(
      201,
    );
    const path = `/me/orders/${body.order.id}`;

    const mine = await server()
      .get(path)
      .set('Authorization', auth(buyer))
      .expect(200);
    await server().get(path).set('Authorization', auth(shopper)).expect(200);
    await server().get(path).set('Authorization', auth(outsider)).expect(404);

    expect(mine.body.order).toEqual(body.order);
  });

  it('GET /me/conversations/:id carries the order once paid', async () => {
    await topUp(50_000);
    const before = await server()
      .get(`/me/conversations/${chatId}`)
      .set('Authorization', auth(shopper))
      .expect(200);
    expect(before.body.conversation.order).toBeNull();

    await pay(buyer, { clientId: uuid(1), count: 1 }).expect(201);
    const after = await server()
      .get(`/me/conversations/${chatId}`)
      .set('Authorization', auth(shopper))
      .expect(200);
    expect(after.body.conversation.order.heldAmount).toBe(2_500_000);
    expect(after.body.conversation.offer.status).toBe('IN_PROGRESS');
  });

  it('pays the next payment (201), then confirms (200, and 200 again)', async () => {
    await topUp(100_000);
    const { body } = await pay(buyer, { clientId: uuid(1), count: 1 }).expect(
      201,
    );
    const path = `/me/orders/${body.order.id}`;

    const next = await server()
      .post(`${path}/payments`)
      .set('Authorization', auth(buyer))
      .send({ clientId: uuid(2), count: 1 })
      .expect(201);
    expect(next.body.order.leftAmount).toBe(0);

    const done = await server()
      .post(`${path}/confirm`)
      .set('Authorization', auth(buyer))
      .send({ clientId: uuid(3) })
      .expect(200);
    const again = await server()
      .post(`${path}/confirm`)
      .set('Authorization', auth(buyer))
      .send({ clientId: uuid(3) })
      .expect(200);
    expect(again.body).toEqual(done.body);
    expect(done.body.order.status).toBe('COMPLETED');

    const shopperWallet = await server()
      .get('/me/wallet')
      .set('Authorization', auth(shopper))
      .expect(200);
    expect(shopperWallet.body.wallet.balanceAmount).toBe(5_000_000);
  });

  it('answers 403 when the shopper tries to pay or confirm', async () => {
    await topUp(100_000);
    const { body } = await pay(buyer, { clientId: uuid(1), count: 1 }).expect(
      201,
    );
    const path = `/me/orders/${body.order.id}`;
    await server()
      .post(`${path}/payments`)
      .set('Authorization', auth(shopper))
      .send({ clientId: uuid(2), count: 1 })
      .expect(403);
    const res = await server()
      .post(`${path}/confirm`)
      .set('Authorization', auth(shopper))
      .send({ clientId: uuid(3) })
      .expect(403);
    expect(res.body.message).toBe('Only the buyer can confirm delivery.');
  });
});
