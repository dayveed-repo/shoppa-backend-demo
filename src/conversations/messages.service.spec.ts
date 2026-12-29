import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { Mock } from 'vitest';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CloudinaryService } from '../uploads/cloudinary.service.js';
import {
  ChatEventsService,
  type ChatEventSink,
} from './chat-events.service.js';
import { CONVERSATION_NOT_FOUND } from './conversations.service.js';
import { CHAT_CLOSED, MessagesService } from './messages.service.js';
import { PHOTO_AGAIN, SEND_AGAIN } from './messages.schemas.js';

const photo = (name: string, width = 1280, height = 960) => ({
  url: `https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/messages/${name}.jpg`,
  width,
  height,
});

describe('MessagesService', () => {
  let prisma: FakePrisma;
  let service: MessagesService;
  let sink: Mock<ChatEventSink>;
  let buyer: string;
  let shopper: string;
  let outsider: string;
  let chatId: string;

  async function user(phone: string, firstName: string, lastName: string) {
    const row = await prisma.user.create({
      data: {
        firstName,
        lastName,
        email: `${phone}@mail.com`,
        phone,
        passwordHash: 'hash',
        avatarUrl: null,
      },
    });
    return row.id;
  }

  /** A buyer's post with an offer from `shopperId`, and its chat. */
  async function offerChat(buyerId: string, shopperId: string) {
    const post = await prisma.post.create({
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
    const offer = await prisma.offer.create({
      data: {
        postId: post.id,
        shopperId,
        priceAmount: 4_850_000,
        conversation: {
          create: {
            postId: post.id,
            buyerId,
            shopperId,
            lastMessageAt: new Date(Date.UTC(2026, 11, 1)),
            messages: {
              create: {
                senderId: shopperId,
                body: 'I can get these.',
                createdAt: new Date(Date.UTC(2026, 11, 1)),
              },
            },
          },
        },
      },
    });
    return offer.conversation.id;
  }

  beforeEach(async () => {
    prisma = createFakePrisma();
    const events = new ChatEventsService();
    sink = vi.fn<ChatEventSink>();
    events.attach(sink);
    service = new MessagesService(
      prisma as unknown as PrismaService,
      new CloudinaryService(
        new ConfigService({ CLOUDINARY_URL: 'cloudinary://k:s@demo-cloud' }),
      ),
      events,
    );
    buyer = await user('+2348031234567', 'Ada', 'Obi');
    shopper = await user('+2348031234601', 'Adamu', 'Garbinus');
    outsider = await user('+2348031234603', 'Tunde', 'Bello');
    chatId = await offerChat(buyer, shopper);
  });

  const send = (userId: string, extra: object = {}) =>
    service.send(userId, chatId, {
      clientId: randomUUID(),
      body: 'Is this the brand you want?',
      images: [],
      ...extra,
    });

  describe('send', () => {
    it('refuses a send once the offer is declined, from either side, but the chat stays readable', async () => {
      prisma.offers[0].status = 'DECLINED';

      await expect(send(shopper)).rejects.toEqual(
        new ForbiddenException(CHAT_CLOSED),
      );
      await expect(send(buyer)).rejects.toEqual(
        new ForbiddenException(CHAT_CLOSED),
      );
      expect(prisma.messages).toHaveLength(1);
      expect(sink).not.toHaveBeenCalled();
      const page = await service.list(shopper, chatId, { page: 1, limit: 30 });
      expect(page.total).toBe(1);
    });

    it('still sends once the offer is paid (in progress)', async () => {
      prisma.offers[0].status = 'IN_PROGRESS';
      await expect(send(shopper)).resolves.toMatchObject({ created: true });
    });

    it('saves the message, moves the chat to now and tells both people', async () => {
      const before = Date.now();
      const { message, created } = await send(buyer);

      expect(created).toBe(true);
      expect(message).toMatchObject({
        senderId: buyer,
        mine: true,
        body: 'Is this the brand you want?',
        images: [],
        readAt: null,
      });
      const chat = prisma.conversations.find((c) => c.id === chatId)!;
      expect(chat.lastMessageAt.getTime()).toBeGreaterThanOrEqual(before);
      expect(chat.lastMessageAt.toISOString()).toBe(message.createdAt);

      expect(sink).toHaveBeenCalledTimes(2);
      expect(sink).toHaveBeenCalledWith(buyer, 'message:new', {
        conversationId: chatId,
        message: expect.objectContaining({ id: message.id, mine: true }),
      });
      expect(sink).toHaveBeenCalledWith(shopper, 'message:new', {
        conversationId: chatId,
        message: expect.objectContaining({ id: message.id, mine: false }),
      });
    });

    it('saves photos in the order they were sent, with no text', async () => {
      const { message } = await send(shopper, {
        body: undefined,
        images: [photo('a'), photo('b', 960, 1280)],
      });
      expect(message.body).toBeNull();
      expect(message.images).toEqual([photo('a'), photo('b', 960, 1280)]);
    });

    it('returns the first message for a repeated send id, without saving or telling again', async () => {
      const clientId = randomUUID();
      const first = await send(buyer, { clientId });
      sink.mockClear();
      const again = await send(buyer, { clientId, body: 'Changed' });

      expect(again).toEqual({ message: first.message, created: false });
      expect(
        prisma.messages.filter((m) => m.clientId === clientId),
      ).toHaveLength(1);
      expect(sink).not.toHaveBeenCalled();
    });

    it('lets the other person use the same send id', async () => {
      const clientId = randomUUID();
      await send(buyer, { clientId });
      expect((await send(shopper, { clientId })).created).toBe(true);
    });

    it('refuses a send id already used in another chat', async () => {
      const otherChat = await offerChat(buyer, outsider);
      const clientId = randomUUID();
      await service.send(buyer, otherChat, {
        clientId,
        body: 'Hi',
        images: [],
      });
      await expect(send(buyer, { clientId })).rejects.toThrow(
        new ConflictException(SEND_AGAIN),
      );
    });

    it('refuses photo links that are not our chat photos', async () => {
      const error = await send(buyer, {
        images: [
          photo('a'),
          {
            ...photo('b'),
            url: 'https://res.cloudinary.com/demo-cloud/image/upload/shoppa/items/b.jpg',
          },
        ],
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({
        fields: { 'images.1.url': PHOTO_AGAIN },
      });
      expect(prisma.messages).toHaveLength(1);
    });

    it('answers 404 to someone outside the chat', async () => {
      await expect(send(outsider)).rejects.toThrow(
        new NotFoundException(CONVERSATION_NOT_FOUND),
      );
      expect(prisma.messages).toHaveLength(1);
    });
  });

  describe('list', () => {
    it('lists newest first, with mine set for whoever is reading', async () => {
      const reply = await send(buyer, { images: [photo('a')] });

      const asShopper = await service.list(shopper, chatId, {
        page: 1,
        limit: 30,
      });
      expect(asShopper).toMatchObject({
        page: 1,
        limit: 30,
        total: 2,
        totalPages: 1,
      });
      expect(asShopper.messages.map((m) => [m.body, m.mine])).toEqual([
        ['Is this the brand you want?', false],
        ['I can get these.', true],
      ]);
      expect(asShopper.messages[0]).toEqual(
        expect.objectContaining({ id: reply.message.id, images: [photo('a')] }),
      );
    });

    it('pages with page numbers', async () => {
      // A minute apart, so the order doesn't hang on a same-millisecond tie.
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        for (let i = 0; i < 4; i++) {
          vi.setSystemTime(Date.UTC(2026, 11, 28, 10, i));
          await send(buyer, { body: `Message ${i}` });
        }
      } finally {
        vi.useRealTimers();
      }
      const second = await service.list(buyer, chatId, { page: 2, limit: 2 });
      expect(second).toMatchObject({ total: 5, totalPages: 3 });
      expect(second.messages.map((m) => m.body)).toEqual([
        'Message 1',
        'Message 0',
      ]);
    });

    it.each([
      ['someone outside the chat', () => [outsider, chatId]],
      ['a missing chat', () => [buyer, randomUUID()]],
      ['a malformed id', () => [buyer, 'nope']],
    ])('answers the same 404 for %s', async (_label, args) => {
      const [userId, id] = args();
      await expect(
        service.list(userId, id, { page: 1, limit: 30 }),
      ).rejects.toThrow(new NotFoundException(CONVERSATION_NOT_FOUND));
    });
  });

  describe('markRead', () => {
    it("marks only the other person's unread messages, at one time, and tells both", async () => {
      await send(shopper, { body: 'Second' });
      const mine = await send(buyer, { body: 'Mine' });
      sink.mockClear();

      const result = await service.markRead(buyer, chatId);

      expect(result.read).toBe(2);
      const fromShopper = prisma.messages.filter((m) => m.senderId === shopper);
      expect(fromShopper.map((m) => m.readAt?.toISOString())).toEqual([
        result.readAt,
        result.readAt,
      ]);
      expect(
        prisma.messages.find((m) => m.id === mine.message.id)!.readAt,
      ).toBeNull();
      const payload = {
        conversationId: chatId,
        readerId: buyer,
        readAt: result.readAt,
      };
      expect(sink).toHaveBeenCalledWith(buyer, 'messages:read', payload);
      expect(sink).toHaveBeenCalledWith(shopper, 'messages:read', payload);
    });

    it('does nothing, and tells no one, when nothing is unread', async () => {
      await service.markRead(buyer, chatId);
      sink.mockClear();
      expect(await service.markRead(buyer, chatId)).toEqual({
        read: 0,
        readAt: null,
      });
      expect(sink).not.toHaveBeenCalled();
    });

    it('answers 404 to someone outside the chat', async () => {
      await expect(service.markRead(outsider, chatId)).rejects.toThrow(
        new NotFoundException(CONVERSATION_NOT_FOUND),
      );
      expect(prisma.messages[0].readAt).toBeNull();
    });
  });
});
