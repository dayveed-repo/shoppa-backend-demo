import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import { AppModule } from '../app.module.js';
import { TokenService } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** POST /posts/:id/offers and GET /me/posts/:id/offers over HTTP. */
const offer = { price: 48_500, message: '  I can get all of these today. ' };

describe('Offer routes (HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;
  let tokens: TokenService;
  let buyer: { id: string; auth: string };
  let postId: string;

  beforeEach(async () => {
    prisma = createFakePrisma();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    tokens = moduleRef.get(TokenService);
    buyer = await signedIn('+2348031234567', 'Ada', 'Obi');
    postId = await makePost(buyer.id);
  });

  afterEach(async () => {
    await app.close();
  });

  async function signedIn(
    phone: string,
    firstName = 'Adamu',
    lastName = 'Garbinus',
  ) {
    const user = await prisma.user.create({
      data: {
        firstName,
        lastName,
        email: `${phone}@mail.com`,
        phone,
        passwordHash: 'hash',
        avatarUrl: null,
      },
    });
    return {
      id: user.id,
      auth: `Bearer ${(await tokens.issue(user.id)).accessToken}`,
    };
  }

  async function makePost(buyerId: string) {
    const row = await prisma.post.create({
      data: {
        buyerId,
        category: 'Grocery (food stuffs)',
        note: 'Pick firm, ripe ones.',
        budgetAmount: 5_000_000,
        paymentType: 'FULL',
        deliveryAddress: 'National Theatre, Iganmu, Lagos',
        items: { create: [{ name: 'Tomatoes', imageUrl: null, position: 0 }] },
        instalments: { create: [] },
      },
    });
    return row.id;
  }

  const server = () => request(app.getHttpServer());
  const makeOffer = (auth: string, id = postId, body: object = offer) =>
    server().post(`/posts/${id}/offers`).set('Authorization', auth).send(body);
  const listOffers = (auth: string, query = '', id = postId) =>
    server().get(`/me/posts/${id}/offers${query}`).set('Authorization', auth);

  describe('POST /posts/:id/offers', () => {
    it('makes an offer and answers 201 with it', async () => {
      const shopper = await signedIn('+2348031234568');
      const res = await makeOffer(shopper.auth).expect(201);

      expect(res.body.offer).toEqual({
        id: expect.any(String),
        postId,
        priceAmount: 4_850_000,
        currency: 'NGN',
        status: 'PENDING',
        conversationId: expect.any(String),
        createdAt: expect.any(String),
      });
      expect(prisma.messages[0].body).toBe('I can get all of these today.');
    });

    it('answers 400 with the field that is wrong', async () => {
      const shopper = await signedIn('+2348031234568');
      const res = await makeOffer(shopper.auth, postId, {
        price: 0,
        message: '',
      }).expect(400);
      expect(res.body.fields).toEqual({
        price: 'Enter a price of at least ₦1.',
        message: 'Write a message to the buyer.',
      });
      expect(prisma.offers).toHaveLength(0);
    });

    it('answers 403 on the caller’s own post', async () => {
      const res = await makeOffer(buyer.auth).expect(403);
      expect(res.body.message).toBe(
        "You can't make an offer on your own post.",
      );
    });

    it('answers 409 for a repeat and for a completed post', async () => {
      const shopper = await signedIn('+2348031234568');
      await makeOffer(shopper.auth).expect(201);
      const repeat = await makeOffer(shopper.auth).expect(409);
      expect(repeat.body.message).toBe(
        "You've already made an offer on this post.",
      );

      const closed = await makePost(buyer.id);
      prisma.posts.find((p) => p.id === closed)!.status = 'COMPLETED';
      const done = await makeOffer(shopper.auth, closed).expect(409);
      expect(done.body.message).toBe("This post isn't taking offers.");
    });

    it('answers 404 for a missing post', async () => {
      const shopper = await signedIn('+2348031234568');
      const res = await makeOffer(shopper.auth, randomUUID()).expect(404);
      expect(res.body.message).toBe('Post not found.');
    });

    it('needs a signed-in user (401)', async () => {
      await server().post(`/posts/${postId}/offers`).send(offer).expect(401);
    });

    it('allows 10 offers a minute per user, then 429', async () => {
      const shopper = await signedIn('+2348031234568');
      for (let i = 0; i < 10; i++) {
        await makeOffer(shopper.auth, await makePost(buyer.id)).expect(201);
      }
      await makeOffer(shopper.auth, await makePost(buyer.id)).expect(429);
      const other = await signedIn('+2348031234569');
      await makeOffer(other.auth).expect(201);
    });
  });

  describe('GET /me/posts/:id/offers', () => {
    it('lists the offers with paging details and short names', async () => {
      const a = await signedIn('+2348031234568', 'Adamu', 'Garbinus');
      const b = await signedIn('+2348031234569', 'Chioma', 'Nwosu');
      await makeOffer(a.auth).expect(201);
      await makeOffer(b.auth).expect(201);

      const res = await listOffers(buyer.auth, '?limit=1&page=2').expect(200);
      expect(res.body).toMatchObject({
        page: 2,
        limit: 1,
        total: 2,
        totalPages: 2,
      });
      expect(res.body.offers).toHaveLength(1);
      expect(res.body.offers[0]).toEqual({
        id: expect.any(String),
        priceAmount: 4_850_000,
        currency: 'NGN',
        status: 'PENDING',
        conversationId: expect.any(String),
        createdAt: expect.any(String),
        shopper: {
          id: expect.any(String),
          name: expect.stringMatching(/^(Adamu G\.|Chioma N\.)$/),
          avatarUrl: null,
        },
      });
    });

    it('defaults to page 1 of 20', async () => {
      const res = await listOffers(buyer.auth).expect(200);
      expect(res.body).toEqual({
        offers: [],
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
      });
    });

    it('answers 400 for bad paging values', async () => {
      const res = await listOffers(buyer.auth, '?page=0&limit=51').expect(400);
      expect(res.body.fields).toEqual({
        page: 'Page must be 1 or more.',
        limit: 'Limit can be at most 50.',
      });
    });

    it('answers 404 to anyone but the post’s owner', async () => {
      const shopper = await signedIn('+2348031234568');
      await makeOffer(shopper.auth).expect(201);
      const res = await listOffers(shopper.auth).expect(404);
      expect(res.body.message).toBe('Post not found.');
      await listOffers(buyer.auth, '', 'nope').expect(404);
    });

    it('needs a signed-in user (401)', async () => {
      await server().get(`/me/posts/${postId}/offers`).expect(401);
    });
  });
});
