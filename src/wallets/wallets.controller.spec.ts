import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import { AppModule } from '../app.module.js';
import { TokenService } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** The wallet routes over HTTP with the real guards, validation and rate limit. */
describe('Wallet routes (HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;
  let tokens: TokenService;

  beforeEach(async () => {
    prisma = createFakePrisma();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    tokens = moduleRef.get(TokenService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function signedIn(phone = '+2348031234567') {
    const user = await prisma.user.create({
      data: {
        firstName: 'Ada',
        lastName: 'Obi',
        email: `${phone}@mail.com`,
        phone,
        passwordHash: 'hash',
        avatarUrl: null,
      },
    });
    return `Bearer ${(await tokens.issue(user.id)).accessToken}`;
  }

  const server = () => request(app.getHttpServer());
  const topUp = (auth: string, body: object) =>
    server().post('/me/wallet/top-ups').set('Authorization', auth).send(body);
  const uuid = (n: number) =>
    `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;

  it('needs a signed-in user on every route', async () => {
    await server().get('/me/wallet').expect(401);
    await server().get('/me/wallet/transactions').expect(401);
    await server()
      .post('/me/wallet/top-ups')
      .send({ clientId: uuid(1), amount: 100 })
      .expect(401);
  });

  it("GET /me/wallet returns only the caller's wallet", async () => {
    const ada = await signedIn();
    const ben = await signedIn('+2348039999999');
    await topUp(ada, { clientId: uuid(1), amount: 500 }).expect(201);

    const mine = await server()
      .get('/me/wallet')
      .set('Authorization', ada)
      .expect(200);
    const theirs = await server()
      .get('/me/wallet')
      .set('Authorization', ben)
      .expect(200);

    expect(mine.body.wallet.balanceAmount).toBe(50_000);
    expect(theirs.body.wallet.balanceAmount).toBe(0);
    expect(theirs.body.wallet.account.number).not.toBe(
      mine.body.wallet.account.number,
    );
  });

  it('top-up: 201 first, 200 with the same body for a repeat', async () => {
    const auth = await signedIn();

    const first = await topUp(auth, {
      clientId: uuid(1),
      amount: 20_000,
    }).expect(201);
    const repeat = await topUp(auth, {
      clientId: uuid(1),
      amount: 20_000,
    }).expect(200);

    expect(repeat.body).toEqual(first.body);
    expect(first.body.wallet.balanceAmount).toBe(2_000_000);
  });

  it('top-up: 409 for a reused clientId with another amount', async () => {
    const auth = await signedIn();
    await topUp(auth, { clientId: uuid(1), amount: 20_000 }).expect(201);
    const res = await topUp(auth, { clientId: uuid(1), amount: 30_000 }).expect(
      409,
    );
    expect(res.body.message).toBe('Send the request again.');
  });

  it('top-up: 400 with a message for each bad field', async () => {
    const auth = await signedIn();

    const low = await topUp(auth, { clientId: 'x', amount: 99 }).expect(400);
    const high = await topUp(auth, {
      clientId: uuid(1),
      amount: 10_000_001,
    }).expect(400);
    const kobo = await topUp(auth, { clientId: uuid(1), amount: 100.5 }).expect(
      400,
    );

    expect(low.body.fields).toEqual({
      clientId: 'Send the request again.',
      amount: 'Top up at least ₦100.',
    });
    expect(high.body.fields).toEqual({ amount: 'Top up at most ₦10,000,000.' });
    expect(kobo.body.fields).toEqual({
      amount: 'Enter the amount in whole naira.',
    });
    expect(prisma.walletTransactions).toHaveLength(0);
  });

  it('top-up: 409 past the cap', async () => {
    const auth = await signedIn();
    await topUp(auth, { clientId: uuid(1), amount: 10_000_000 }).expect(201);
    const res = await topUp(auth, { clientId: uuid(2), amount: 100 }).expect(
      409,
    );
    expect(res.body.message).toBe(
      'Your wallet is full. It can hold up to ₦10,000,000.',
    );
  });

  it("GET /me/wallet/transactions pages the caller's history", async () => {
    const auth = await signedIn();
    await topUp(auth, { clientId: uuid(1), amount: 100 }).expect(201);
    await topUp(auth, { clientId: uuid(2), amount: 200 }).expect(201);

    const res = await server()
      .get('/me/wallet/transactions?limit=1')
      .set('Authorization', auth)
      .expect(200);

    expect(res.body).toMatchObject({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    expect(res.body.transactions[0]).toMatchObject({
      kind: 'TOP_UP',
      title: 'Wallet top-up',
    });
  });

  it('allows 10 top-ups a minute per user, then 429', async () => {
    const auth = await signedIn();
    for (let i = 1; i <= 10; i++)
      await topUp(auth, { clientId: uuid(i), amount: 100 }).expect(201);
    await topUp(auth, { clientId: uuid(11), amount: 100 }).expect(429);
  });
});
