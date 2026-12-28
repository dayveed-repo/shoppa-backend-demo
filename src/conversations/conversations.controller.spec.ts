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

/** GET /me/conversations, /unread and /:id over HTTP with the real guards and pipes. */
describe('Chat routes (HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;
  let tokens: TokenService;
  let buyer: { id: string; auth: string };
  let shopper: { id: string; auth: string };
  let outsider: { id: string; auth: string };
  let chatId: string;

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
    shopper = await signedIn('+2348031234601', 'Adamu', 'Garbinus');
    outsider = await signedIn('+2348031234603', 'Tunde', 'Bello');
    chatId = await offerChat();
  });

  afterEach(async () => {
    await app.close();
  });

  async function signedIn(phone: string, firstName: string, lastName: string) {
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

  async function offerChat() {
    const post = await prisma.post.create({
      data: {
        buyerId: buyer.id,
        category: 'Grocery (food stuffs)',
        note: 'Pick firm, ripe ones.',
        budgetAmount: 5_000_000,
        paymentType: 'FULL',
        deliveryAddress: 'National Theatre, Iganmu, Lagos',
        items: { create: [{ name: 'Tomatoes', imageUrl: null, position: 0 }] },
        instalments: { create: [] },
      },
    });
    const offer = await prisma.offer.create({
      data: {
        postId: post.id,
        shopperId: shopper.id,
        priceAmount: 4_850_000,
        conversation: {
          create: {
            postId: post.id,
            buyerId: buyer.id,
            shopperId: shopper.id,
            messages: {
              create: { senderId: shopper.id, body: 'I can get these.' },
            },
          },
        },
      },
    });
    return offer.conversation.id;
  }

  const get = (path: string, auth?: string) => {
    const req = request(app.getHttpServer()).get(path);
    return auth ? req.set('Authorization', auth) : req;
  };

  it('needs a signed-in user', async () => {
    await get('/me/conversations').expect(401);
    await get('/me/conversations/unread').expect(401);
    await get(`/me/conversations/${chatId}`).expect(401);
  });

  it("lists the buyer's chats with the shopper's short name and the unread count", async () => {
    const res = await get('/me/conversations', buyer.auth).expect(200);
    expect(res.body).toMatchObject({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
    expect(res.body.conversations).toEqual([
      {
        id: chatId,
        post: { id: expect.any(String), category: 'Grocery (food stuffs)' },
        other: { id: shopper.id, name: 'Adamu G.', avatarUrl: null },
        role: 'BUYER',
        lastMessage: {
          id: expect.any(String),
          body: 'I can get these.',
          imageCount: 0,
          mine: false,
          createdAt: expect.any(String),
        },
        unreadCount: 1,
        lastMessageAt: expect.any(String),
      },
    ]);
    // Never the other person's phone, email or full last name.
    expect(JSON.stringify(res.body)).not.toMatch(/Garbinus|@mail\.com|\+234/);
  });

  it('refuses a page size over 50', async () => {
    const res = await get('/me/conversations?limit=51', buyer.auth).expect(400);
    expect(res.body.fields).toEqual({ limit: 'Limit can be at most 50.' });
  });

  it('counts chats with unread messages for the tab dot', async () => {
    await get('/me/conversations/unread', buyer.auth)
      .expect(200)
      .expect({ conversations: 1 });
    await get('/me/conversations/unread', shopper.auth)
      .expect(200)
      .expect({ conversations: 0 });
  });

  it('opens a chat for either person in it', async () => {
    const res = await get(`/me/conversations/${chatId}`, shopper.auth).expect(
      200,
    );
    expect(res.body.conversation).toMatchObject({
      id: chatId,
      role: 'SHOPPER',
      other: { id: buyer.id, name: 'Ada O.' },
      offer: { priceAmount: 4_850_000, currency: 'NGN', status: 'PENDING' },
      post: {
        category: 'Grocery (food stuffs)',
        items: [{ name: 'Tomatoes' }],
      },
    });
    await get(`/me/conversations/${chatId}`, buyer.auth).expect(200);
  });

  it.each([
    ['someone outside the chat', () => [outsider.auth, chatId]],
    ['a missing chat', () => [buyer.auth, randomUUID()]],
    ['a malformed id', () => [buyer.auth, 'nope']],
  ])('answers 404 for %s', async (_label, args) => {
    const [auth, id] = args();
    const res = await get(`/me/conversations/${id}`, auth).expect(404);
    expect(res.body.message).toBe('Conversation not found.');
  });
});
