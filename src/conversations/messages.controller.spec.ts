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
import { CloudinaryService } from '../uploads/cloudinary.service.js';

/** The message routes over HTTP with the real guards, pipes and rate limit. */
describe('Message routes (HTTP)', () => {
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
      .overrideProvider(CloudinaryService)
      .useValue({
        isOwnMessageImage: (url: string) => url.includes('/shoppa/messages/'),
      })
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

  const send = (auth: string, body: object, id = chatId) =>
    request(app.getHttpServer())
      .post(`/me/conversations/${id}/messages`)
      .set('Authorization', auth)
      .send(body);

  it('needs a signed-in user', async () => {
    await request(app.getHttpServer())
      .get(`/me/conversations/${chatId}/messages`)
      .expect(401);
    await request(app.getHttpServer())
      .post(`/me/conversations/${chatId}/messages`)
      .send({ clientId: randomUUID(), body: 'Hi' })
      .expect(401);
    await request(app.getHttpServer())
      .post(`/me/conversations/${chatId}/read`)
      .expect(401);
  });

  it('answers 201 for a new message and 200 with the same one for a repeat', async () => {
    const clientId = randomUUID();
    const first = await send(buyer.auth, {
      clientId,
      body: '  Hi there ',
    }).expect(201);
    expect(first.body.message).toMatchObject({
      clientId,
      senderId: buyer.id,
      mine: true,
      body: 'Hi there',
      images: [],
      readAt: null,
    });
    const again = await send(buyer.auth, { clientId, body: 'Hi there' }).expect(
      200,
    );
    expect(again.body.message.id).toBe(first.body.message.id);
  });

  it('sends a photo-only message', async () => {
    const photo = {
      url: 'https://res.cloudinary.com/demo/image/upload/shoppa/messages/a.jpg',
      width: 1280,
      height: 960,
    };
    const res = await send(shopper.auth, {
      clientId: randomUUID(),
      images: [photo],
    }).expect(201);
    expect(res.body.message).toMatchObject({ body: null, images: [photo] });
  });

  it('answers 400 with field messages', async () => {
    const empty = await send(buyer.auth, { clientId: randomUUID() }).expect(
      400,
    );
    expect(empty.body.fields).toEqual({
      body: 'Write a message or add a photo.',
    });

    const foreign = await send(buyer.auth, {
      clientId: randomUUID(),
      images: [
        {
          url: 'https://example.com/shoppa/items/a.jpg',
          width: 10,
          height: 10,
        },
      ],
    }).expect(400);
    expect(foreign.body.fields).toEqual({
      'images.0.url': 'Upload the photo again.',
    });
  });

  it('lists messages 30 a page, newest first', async () => {
    await send(buyer.auth, { clientId: randomUUID(), body: 'Reply' }).expect(
      201,
    );
    const res = await request(app.getHttpServer())
      .get(`/me/conversations/${chatId}/messages`)
      .set('Authorization', shopper.auth)
      .expect(200);
    expect(res.body).toMatchObject({
      page: 1,
      limit: 30,
      total: 2,
      totalPages: 1,
    });
    expect(res.body.messages.map((m: { body: string }) => m.body)).toEqual([
      'Reply',
      'I can get these.',
    ]);
  });

  it("marks the other person's messages read", async () => {
    const res = await request(app.getHttpServer())
      .post(`/me/conversations/${chatId}/read`)
      .set('Authorization', buyer.auth)
      .expect(200);
    expect(res.body).toEqual({ read: 1, readAt: expect.any(String) });
    await request(app.getHttpServer())
      .post(`/me/conversations/${chatId}/read`)
      .set('Authorization', buyer.auth)
      .expect(200)
      .expect({ read: 0, readAt: null });
  });

  it('answers 404 to someone outside the chat on every route', async () => {
    const server = app.getHttpServer();
    for (const res of [
      await request(server)
        .get(`/me/conversations/${chatId}/messages`)
        .set('Authorization', outsider.auth),
      await send(outsider.auth, { clientId: randomUUID(), body: 'Hi' }),
      await request(server)
        .post(`/me/conversations/${chatId}/read`)
        .set('Authorization', outsider.auth),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Conversation not found.');
    }
  });

  it('allows 30 messages a minute per user, then 429; the other person is not held up', async () => {
    for (let i = 0; i < 30; i++) {
      await send(buyer.auth, { clientId: randomUUID(), body: `M${i}` }).expect(
        201,
      );
    }
    await send(buyer.auth, { clientId: randomUUID(), body: 'One more' }).expect(
      429,
    );
    await send(shopper.auth, { clientId: randomUUID(), body: 'Hi' }).expect(
      201,
    );
  });
});
