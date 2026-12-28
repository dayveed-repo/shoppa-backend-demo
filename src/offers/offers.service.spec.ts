import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import { Prisma } from '../generated/prisma/client.js';
import { POST_NOT_FOUND } from '../posts/posts.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  NOT_OPEN_MESSAGE,
  OffersService,
  OWN_POST_MESSAGE,
  REPEAT_OFFER_MESSAGE,
} from './offers.service.js';

const offer = { price: 48_500, message: 'I can get all of these today.' };

describe('OffersService', () => {
  let prisma: FakePrisma;
  let service: OffersService;
  let buyer: string;
  let postId: string;

  async function user(phone: string, firstName = 'Test', lastName = 'User') {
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

  async function post(buyerId: string) {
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

  beforeEach(async () => {
    prisma = createFakePrisma();
    service = new OffersService(prisma as unknown as PrismaService);
    buyer = await user('+2348031234567');
    postId = await post(buyer);
  });

  describe('create', () => {
    it('saves the offer, its conversation and the first message together', async () => {
      const shopper = await user('+2348031234568');
      const result = await service.create(shopper, postId, offer);

      expect(result).toEqual({
        id: expect.any(String),
        postId,
        priceAmount: 4_850_000,
        currency: 'NGN',
        status: 'PENDING',
        conversationId: expect.any(String),
        createdAt: expect.any(String),
      });
      expect(prisma.conversations).toEqual([
        expect.objectContaining({
          id: result.conversationId,
          offerId: result.id,
          postId,
          buyerId: buyer,
          shopperId: shopper,
        }),
      ]);
      expect(prisma.messages).toEqual([
        expect.objectContaining({
          conversationId: result.conversationId,
          senderId: shopper,
          body: offer.message,
        }),
      ]);
    });

    it('dates the chat’s last message to the offer’s message, so the chat sorts by it', async () => {
      const shopper = await user('+2348031234568');
      await service.create(shopper, postId, offer);

      const [chat] = prisma.conversations;
      const [first] = prisma.messages;
      expect(chat.lastMessageAt).toBeInstanceOf(Date);
      expect(chat.lastMessageAt).toEqual(first.createdAt);
    });

    it('allows a price above the buyer’s budget', async () => {
      const shopper = await user('+2348031234568');
      const result = await service.create(shopper, postId, {
        ...offer,
        price: 60_000,
      });
      expect(result.priceAmount).toBe(6_000_000);
    });

    it('refuses an offer on the shopper’s own post (403)', async () => {
      await expect(service.create(buyer, postId, offer)).rejects.toEqual(
        new ForbiddenException(OWN_POST_MESSAGE),
      );
      expect(prisma.offers).toHaveLength(0);
    });

    it('refuses a post that isn’t open (409)', async () => {
      const shopper = await user('+2348031234568');
      prisma.posts[0].status = 'COMPLETED';
      await expect(service.create(shopper, postId, offer)).rejects.toEqual(
        new ConflictException(NOT_OPEN_MESSAGE),
      );
    });

    it('refuses a second offer from the same shopper (409)', async () => {
      const shopper = await user('+2348031234568');
      await service.create(shopper, postId, offer);
      await expect(service.create(shopper, postId, offer)).rejects.toEqual(
        new ConflictException(REPEAT_OFFER_MESSAGE),
      );
      expect(prisma.offers).toHaveLength(1);
      expect(prisma.conversations).toHaveLength(1);
    });

    it('lets different shoppers offer on the same post', async () => {
      await service.create(await user('+2348031234568'), postId, offer);
      await service.create(await user('+2348031234569'), postId, offer);
      expect(prisma.offers).toHaveLength(2);
    });

    it('answers 409 when two offers race past the check', async () => {
      const shopper = await user('+2348031234568');
      const clash = new Prisma.PrismaClientKnownRequestError('Unique', {
        code: 'P2002',
        clientVersion: 'fake',
      });
      vi.spyOn(prisma.offer, 'create').mockRejectedValueOnce(clash);
      await expect(service.create(shopper, postId, offer)).rejects.toEqual(
        new ConflictException(REPEAT_OFFER_MESSAGE),
      );
    });

    it('answers 401 when the shopper’s account is gone', async () => {
      await expect(
        service.create(randomUUID(), postId, offer),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('answers the same 404 for a missing post and a malformed id', async () => {
      const shopper = await user('+2348031234568');
      for (const id of [randomUUID(), 'not-a-uuid']) {
        await expect(service.create(shopper, id, offer)).rejects.toEqual(
          new NotFoundException(POST_NOT_FOUND),
        );
      }
    });
  });

  describe('listForMyPost', () => {
    /** Offers from `count` shoppers, one minute apart, oldest first. */
    async function seed(count: number) {
      for (let i = 0; i < count; i++) {
        const shopper = await user(
          `+23480312346${String(i).padStart(2, '0')}`,
          `Shopper${i}`,
          'Garbinus',
        );
        const made = await service.create(shopper, postId, {
          ...offer,
          price: 1_000 + i,
        });
        prisma.offers.find((o) => o.id === made.id)!.createdAt = new Date(
          Date.UTC(2026, 11, 28, 9, i),
        );
      }
    }

    it('pages through the offers newest first', async () => {
      await seed(45);
      const first = await service.listForMyPost(buyer, postId, {
        page: 1,
        limit: 20,
      });
      const last = await service.listForMyPost(buyer, postId, {
        page: 3,
        limit: 20,
      });

      expect(first).toMatchObject({
        page: 1,
        limit: 20,
        total: 45,
        totalPages: 3,
      });
      expect(first.offers).toHaveLength(20);
      expect(first.offers[0].priceAmount).toBe(104_400);
      expect(last.offers).toHaveLength(5);
      expect(last.offers.at(-1)?.priceAmount).toBe(100_000);
    });

    it('keeps the same order for offers made at the same moment', async () => {
      await seed(3);
      for (const o of prisma.offers) o.createdAt = new Date(0);
      const a = await service.listForMyPost(buyer, postId, {
        page: 1,
        limit: 20,
      });
      const b = await service.listForMyPost(buyer, postId, {
        page: 1,
        limit: 20,
      });
      expect(a.offers.map((o) => o.id)).toEqual(b.offers.map((o) => o.id));
      const ids = a.offers.map((o) => o.id);
      expect(ids).toEqual([...ids].sort().reverse());
    });

    it('shows the shopper by short name with the conversation', async () => {
      await seed(1);
      const { offers } = await service.listForMyPost(buyer, postId, {
        page: 1,
        limit: 20,
      });
      expect(offers[0]).toMatchObject({
        shopper: { name: 'Shopper0 G.', avatarUrl: null },
        conversationId: prisma.conversations[0].id,
        currency: 'NGN',
        status: 'PENDING',
      });
    });

    it('only counts the offers on this post', async () => {
      await seed(2);
      const other = await post(buyer);
      await service.create(await user('+2348031239999'), other, offer);
      const page = await service.listForMyPost(buyer, postId, {
        page: 1,
        limit: 20,
      });
      expect(page.total).toBe(2);
    });

    it('returns an empty page past the end', async () => {
      await seed(2);
      const page = await service.listForMyPost(buyer, postId, {
        page: 5,
        limit: 20,
      });
      expect(page).toMatchObject({ offers: [], total: 2, totalPages: 1 });
    });

    it('answers 404 for someone else’s post, a missing one and a malformed id', async () => {
      const stranger = await user('+2348031230000');
      for (const [caller, id] of [
        [stranger, postId],
        [buyer, randomUUID()],
        [buyer, 'nope'],
      ]) {
        await expect(
          service.listForMyPost(caller, id, { page: 1, limit: 20 }),
        ).rejects.toEqual(new NotFoundException(POST_NOT_FOUND));
      }
    });
  });
});
