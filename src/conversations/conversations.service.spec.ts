import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  CONVERSATION_NOT_FOUND,
  ConversationsService,
} from './conversations.service.js';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 28, 10, minute));
const page1 = { page: 1, limit: 20 };

describe('ConversationsService', () => {
  let prisma: FakePrisma;
  let service: ConversationsService;
  let buyer: string;
  let adamu: string;
  let chioma: string;
  let outsider: string;
  let postId: string;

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

  async function post(buyerId: string, category = 'Grocery (food stuffs)') {
    const row = await prisma.post.create({
      data: {
        buyerId,
        category,
        note: 'Pick firm, ripe ones.',
        budgetAmount: 5_000_000,
        paymentType: 'TWO_INSTALMENTS',
        deliveryAddress: 'National Theatre, Iganmu, Lagos',
        items: {
          create: [
            { name: 'Rice', imageUrl: null, position: 1 },
            { name: 'Tomatoes', imageUrl: null, position: 0 },
          ],
        },
        instalments: {
          create: [
            { position: 0, amount: 2_500_000 },
            { position: 1, amount: 2_500_000 },
          ],
        },
      },
    });
    return row.id;
  }

  /** An offer on `postId` with its chat; the offer message is sent at `at`. */
  async function chat(
    postId: string,
    buyerId: string,
    shopperId: string,
    at: Date,
  ) {
    const offer = await prisma.offer.create({
      data: {
        postId,
        shopperId,
        priceAmount: 4_850_000,
        conversation: {
          create: {
            postId,
            buyerId,
            shopperId,
            lastMessageAt: at,
            messages: {
              create: {
                senderId: shopperId,
                body: 'I can get these.',
                createdAt: at,
              },
            },
          },
        },
      },
    });
    return offer.conversation.id;
  }

  /** Adds a message straight to the fake, as later steps will save them. */
  function message(
    conversationId: string,
    senderId: string,
    at: Date,
    extra: { body?: string | null; readAt?: Date | null; images?: number } = {},
  ) {
    const id = randomUUID();
    prisma.messages.push({
      id,
      conversationId,
      senderId,
      body: extra.body === undefined ? 'Hello' : extra.body,
      clientId: null,
      readAt: extra.readAt ?? null,
      createdAt: at,
    });
    for (let position = 0; position < (extra.images ?? 0); position++) {
      prisma.messageImages.push({
        id: randomUUID(),
        messageId: id,
        url: `https://res.cloudinary.com/demo/image/upload/shoppa/messages/${position}.jpg`,
        width: 1280,
        height: 960,
        position,
        createdAt: at,
      });
    }
    const row = prisma.conversations.find((c) => c.id === conversationId)!;
    if (at > row.lastMessageAt) row.lastMessageAt = at;
    return id;
  }

  beforeEach(async () => {
    prisma = createFakePrisma();
    service = new ConversationsService(prisma as unknown as PrismaService);
    buyer = await user('+2348031234567', 'Ada', 'Obi');
    adamu = await user('+2348031234601', 'Adamu', 'Garbinus');
    chioma = await user('+2348031234602', 'Chioma', 'Nwosu');
    outsider = await user('+2348031234603', 'Tunde', 'Bello');
    postId = await post(buyer);
  });

  describe('listMine', () => {
    it('lists the chats the user is in, latest message first', async () => {
      const first = await chat(postId, buyer, adamu, at(1));
      const second = await chat(postId, buyer, chioma, at(2));
      message(first, buyer, at(5));

      const mine = await service.listMine(buyer, page1);
      expect(mine.conversations.map((c) => c.id)).toEqual([first, second]);
      expect(mine.conversations[0].lastMessageAt).toBe(at(5).toISOString());

      const adamus = await service.listMine(adamu, page1);
      expect(adamus.conversations.map((c) => c.id)).toEqual([first]);
      expect((await service.listMine(outsider, page1)).total).toBe(0);
    });

    it('shows each side the other person, by first name and initial', async () => {
      await chat(postId, buyer, adamu, at(1));

      const [asBuyer] = (await service.listMine(buyer, page1)).conversations;
      expect(asBuyer).toMatchObject({
        role: 'BUYER',
        other: { id: adamu, name: 'Adamu G.', avatarUrl: null },
        post: { id: postId, category: 'Grocery (food stuffs)' },
      });

      const [asShopper] = (await service.listMine(adamu, page1)).conversations;
      expect(asShopper).toMatchObject({
        role: 'SHOPPER',
        other: { id: buyer, name: 'Ada O.' },
      });
    });

    it('gives the newest message, whose it is and how many photos it has', async () => {
      const id = await chat(postId, buyer, adamu, at(1));
      const photo = message(id, buyer, at(3), { body: null, images: 2 });

      const [asBuyer] = (await service.listMine(buyer, page1)).conversations;
      expect(asBuyer.lastMessage).toEqual({
        id: photo,
        body: null,
        imageCount: 2,
        mine: true,
        createdAt: at(3).toISOString(),
      });
      const [asShopper] = (await service.listMine(adamu, page1)).conversations;
      expect(asShopper.lastMessage?.mine).toBe(false);
    });

    it("counts only the other person's unread messages", async () => {
      const id = await chat(postId, buyer, adamu, at(1));
      message(id, adamu, at(2));
      message(id, adamu, at(3), { readAt: at(4) });
      message(id, buyer, at(5));

      const [asBuyer] = (await service.listMine(buyer, page1)).conversations;
      // The offer message and one more from Adamu; the read one doesn't count.
      expect(asBuyer.unreadCount).toBe(2);
      const [asShopper] = (await service.listMine(adamu, page1)).conversations;
      expect(asShopper.unreadCount).toBe(1);
    });

    it('pages with page numbers', async () => {
      for (let i = 0; i < 3; i++) {
        const shopper = await user(`+23480312346${10 + i}`, 'Shopper', 'X');
        await chat(postId, buyer, shopper, at(i));
      }
      const second = await service.listMine(buyer, { page: 2, limit: 2 });
      expect(second).toMatchObject({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(second.conversations).toHaveLength(1);
      expect(second.conversations[0].lastMessageAt).toBe(at(0).toISOString());
    });
  });

  describe('countUnread', () => {
    it('counts the chats with at least one unread message', async () => {
      const first = await chat(postId, buyer, adamu, at(1));
      const second = await chat(postId, buyer, chioma, at(2));
      message(first, adamu, at(3));
      for (const m of prisma.messages) {
        if (m.conversationId === second) m.readAt = at(4);
      }

      expect(await service.countUnread(buyer)).toEqual({ conversations: 1 });
      // Adamu has nothing unread: every message in his chat is his own.
      expect(await service.countUnread(adamu)).toEqual({ conversations: 0 });
      expect(await service.countUnread(outsider)).toEqual({ conversations: 0 });
    });
  });

  describe('findMine', () => {
    it('gives either side the chat with its offer and the post in full', async () => {
      const id = await chat(postId, buyer, adamu, at(1));

      const asShopper = await service.findMine(adamu, id);
      expect(asShopper).toMatchObject({
        id,
        role: 'SHOPPER',
        other: { id: buyer, name: 'Ada O.' },
        offer: { priceAmount: 4_850_000, currency: 'NGN', status: 'PENDING' },
        post: {
          id: postId,
          note: 'Pick firm, ripe ones.',
          paymentType: 'TWO_INSTALMENTS',
          deliveryAddress: 'National Theatre, Iganmu, Lagos',
        },
      });
      expect(asShopper.post.items.map((i) => i.name)).toEqual([
        'Tomatoes',
        'Rice',
      ]);
      expect(asShopper.post.instalments).toHaveLength(2);
      expect((await service.findMine(buyer, id)).role).toBe('BUYER');
    });

    it.each([
      ['someone outside the chat', 'outsider'],
      ['a chat that does not exist', 'missing'],
      ['a malformed id', 'malformed'],
    ])('answers the same 404 for %s', async (_label, kind) => {
      const id = await chat(postId, buyer, adamu, at(1));
      const [userId, chatId] =
        kind === 'outsider'
          ? [outsider, id]
          : kind === 'missing'
            ? [buyer, randomUUID()]
            : [buyer, 'not-a-uuid'];
      await expect(service.findMine(userId, chatId)).rejects.toThrow(
        new NotFoundException(CONVERSATION_NOT_FOUND),
      );
    });
  });
});
