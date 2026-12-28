import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CloudinaryService } from '../uploads/cloudinary.service.js';
import type { CreatePostBody } from './posts.schemas.js';
import { POST_NOT_FOUND, PostsService } from './posts.service.js';

const body = (category: string): CreatePostBody => ({
  category,
  note: 'Pick firm, ripe ones.',
  budget: 50_000,
  paymentType: 'TWO_INSTALMENTS',
  deliveryAddress: 'National Theatre, Iganmu, Lagos',
  items: [{ name: 'Tomatoes' }, { name: 'Prawns' }, { name: 'Rice' }],
});

describe('PostsService: my posts', () => {
  let prisma: FakePrisma;
  let service: PostsService;
  let ada: string;
  let bola: string;

  async function buyer(phone: string) {
    const user = await prisma.user.create({
      data: {
        firstName: 'Test',
        lastName: 'Buyer',
        email: `${phone}@mail.com`,
        phone,
        passwordHash: 'hash',
        avatarUrl: null,
      },
    });
    return user.id;
  }

  /** Creates `count` posts for a buyer, one minute apart, oldest first. */
  async function seed(buyerId: string, count: number, from = 0) {
    for (let i = 0; i < count; i++) {
      const post = await service.create(buyerId, body(`Post ${from + i + 1}`));
      const row = prisma.posts.find((p) => p.id === post.id)!;
      row.createdAt = new Date(Date.UTC(2026, 11, 1, 9, from + i));
    }
  }

  beforeEach(async () => {
    prisma = createFakePrisma();
    const cloudinary = new CloudinaryService(
      new ConfigService({ CLOUDINARY_URL: 'cloudinary://k:s@demo-cloud' }),
    );
    service = new PostsService(prisma as unknown as PrismaService, cloudinary);
    ada = await buyer('+2348031234567');
    bola = await buyer('+2348031234568');
  });

  describe('listMine', () => {
    it('returns only the buyer’s posts, newest first, as summaries', async () => {
      await seed(ada, 3);
      await seed(bola, 2, 10);

      const page = await service.listMine(ada, { page: 1, limit: 20 });

      expect(page).toMatchObject({
        page: 1,
        limit: 20,
        total: 3,
        totalPages: 1,
      });
      expect(page.posts.map((p) => p.category)).toEqual([
        'Post 3',
        'Post 2',
        'Post 1',
      ]);
      expect(page.posts[0]).toEqual({
        id: expect.any(String),
        category: 'Post 3',
        budgetAmount: 5_000_000,
        currency: 'NGN',
        paymentType: 'TWO_INSTALMENTS',
        deliveryAddress: 'National Theatre, Iganmu, Lagos',
        status: 'OPEN',
        itemCount: 3,
        createdAt: '2026-12-01T09:02:00.000Z',
      });
    });

    it('pages through 45 posts in pages of 20', async () => {
      await seed(ada, 45);

      const first = await service.listMine(ada, { page: 1, limit: 20 });
      const third = await service.listMine(ada, { page: 3, limit: 20 });

      expect(first).toMatchObject({ total: 45, totalPages: 3 });
      expect(first.posts).toHaveLength(20);
      expect(first.posts[0].category).toBe('Post 45');
      expect(third.posts.map((p) => p.category)).toEqual([
        'Post 5',
        'Post 4',
        'Post 3',
        'Post 2',
        'Post 1',
      ]);
    });

    it('gives an empty page past the end, with the real total', async () => {
      await seed(ada, 2);
      const page = await service.listMine(ada, { page: 4, limit: 20 });
      expect(page).toEqual({
        posts: [],
        page: 4,
        limit: 20,
        total: 2,
        totalPages: 1,
      });
    });

    it('filters by status', async () => {
      await seed(ada, 3);
      prisma.posts.find((p) => p.category === 'Post 2')!.status = 'COMPLETED';

      const open = await service.listMine(ada, {
        status: 'OPEN',
        page: 1,
        limit: 20,
      });
      const done = await service.listMine(ada, {
        status: 'COMPLETED',
        page: 1,
        limit: 20,
      });

      expect(open.posts.map((p) => p.category)).toEqual(['Post 3', 'Post 1']);
      expect(done).toMatchObject({
        total: 1,
        posts: [{ category: 'Post 2', status: 'COMPLETED' }],
      });
    });

    it('keeps a stable order for posts made at the same moment', async () => {
      await seed(ada, 3);
      for (const row of prisma.posts)
        row.createdAt = new Date('2026-12-01T09:00:00Z');

      const ids = (
        await service.listMine(ada, { page: 1, limit: 20 })
      ).posts.map((p) => p.id);

      expect(ids).toEqual([...ids].sort().reverse());
    });

    it('has no pages for a buyer with no posts', async () => {
      expect(await service.listMine(ada, { page: 1, limit: 20 })).toEqual({
        posts: [],
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
      });
    });
  });

  describe('findMine', () => {
    it('returns the buyer’s post in full, items and instalments in order', async () => {
      const created = await service.create(ada, body('Grocery (food stuffs)'));
      const post = await service.findMine(ada, created.id);
      expect(post).toEqual(created);
      expect(post.items.map((i) => i.name)).toEqual([
        'Tomatoes',
        'Prawns',
        'Rice',
      ]);
      expect(post.instalments).toEqual([
        { position: 1, amount: 2_500_000 },
        { position: 2, amount: 2_500_000 },
      ]);
    });

    it.each([
      [
        'someone else’s post',
        async () => (await service.create(bola, body('Theirs'))).id,
      ],
      [
        'a post that doesn’t exist',
        async () => '6f1c2a40-1111-4a7e-9a52-0b6f3c1e2d4f',
      ],
      ['an id that isn’t a UUID', async () => 'not-an-id'],
    ])('answers 404 for %s', async (_, id) => {
      await expect(service.findMine(ada, await id())).rejects.toEqual(
        new NotFoundException(POST_NOT_FOUND),
      );
    });
  });
});
