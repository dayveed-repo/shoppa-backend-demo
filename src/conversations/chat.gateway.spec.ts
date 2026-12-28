import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import { AppModule } from '../app.module.js';
import { TokenService } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SESSION_EXPIRED_EVENT, UNAUTHORIZED } from './chat.gateway.js';

/**
 * The realtime gateway on a real port, with a real socket.io client: token
 * check, each person's room, both events, and closing at token expiry.
 */
describe('Chat socket', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;
  let tokens: TokenService;
  let url: string;
  let buyer: { id: string; token: string };
  let shopper: { id: string; token: string };
  let outsider: { id: string; token: string };
  let chatId: string;
  const sockets: Socket[] = [];

  beforeEach(async () => {
    prisma = createFakePrisma();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    url = `http://127.0.0.1:${port}`;
    tokens = moduleRef.get(TokenService);
    buyer = await signedIn('+2348031234567', 'Ada', 'Obi');
    shopper = await signedIn('+2348031234601', 'Adamu', 'Garbinus');
    outsider = await signedIn('+2348031234603', 'Tunde', 'Bello');
    chatId = await offerChat();
  });

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.disconnect();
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
    return { id: user.id, token: (await tokens.issue(user.id)).accessToken };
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

  /** A client that has connected, or the error that stopped it. */
  function connect(token?: string): Promise<Socket> {
    const socket = io(url, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      auth: token === undefined ? {} : { token },
    });
    sockets.push(socket);
    return new Promise((resolve, reject) => {
      socket.once('connect', () => resolve(socket));
      socket.once('connect_error', reject);
    });
  }

  /** The next `event` on `socket`, or a failure after `ms`. */
  function next<T>(socket: Socket, event: string, ms = 2000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`no ${event} within ${ms} ms`)),
        ms,
      );
      socket.once(event, (payload: T) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  }

  const sendAs = (token: string, body: string) =>
    request(app.getHttpServer())
      .post(`/me/conversations/${chatId}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ clientId: randomUUID(), body });

  it.each([
    ['no token', undefined],
    ['a bad token', 'not-a-token'],
  ])('refuses a socket with %s', async (_label, token) => {
    await expect(connect(token)).rejects.toThrow(UNAUTHORIZED);
  });

  it('delivers a new message to both people, mine set for each, and to no one else', async () => {
    const asBuyer = await connect(buyer.token);
    const asShopper = await connect(shopper.token);
    const asOutsider = await connect(outsider.token);
    const outsiderGot = vi.fn();
    asOutsider.on('message:new', outsiderGot);

    const buyerGets = next<{
      conversationId: string;
      message: { body: string; mine: boolean };
    }>(asBuyer, 'message:new');
    const shopperGets = next<{ message: { mine: boolean } }>(
      asShopper,
      'message:new',
    );
    await sendAs(shopper.token, 'Found the brand you wanted').expect(201);

    expect(await buyerGets).toMatchObject({
      conversationId: chatId,
      message: { body: 'Found the brand you wanted', mine: false },
    });
    expect((await shopperGets).message.mine).toBe(true);
    expect(outsiderGot).not.toHaveBeenCalled();
  });

  it('reaches every device a person has open', async () => {
    const phone = await connect(buyer.token);
    const tablet = await connect(buyer.token);
    const both = Promise.all([
      next(phone, 'message:new'),
      next(tablet, 'message:new'),
    ]);
    await sendAs(shopper.token, 'Hello').expect(201);
    await expect(both).resolves.toHaveLength(2);
  });

  it('tells the sender when the other person reads the chat', async () => {
    const asShopper = await connect(shopper.token);
    const read = next<{
      conversationId: string;
      readerId: string;
      readAt: string;
    }>(asShopper, 'messages:read');

    await request(app.getHttpServer())
      .post(`/me/conversations/${chatId}/read`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);

    expect(await read).toEqual({
      conversationId: chatId,
      readerId: buyer.id,
      readAt: expect.any(String),
    });
  });

  it('closes the socket when its token runs out', async () => {
    const short = await app.get(JwtService).signAsync(
      {},
      {
        secret: process.env.JWT_ACCESS_SECRET,
        subject: buyer.id,
        audience: 'shoppa:access',
        expiresIn: 2,
      },
    );
    const socket = await connect(short);
    const expired = next(socket, SESSION_EXPIRED_EVENT, 4000);
    const closed = next<string>(socket, 'disconnect', 4000);

    await expired;
    expect(await closed).toBe('io server disconnect');
  });
});
