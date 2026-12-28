import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CloudinaryService } from '../uploads/cloudinary.service.js';
import type { CreatePostBody } from './posts.schemas.js';
import { PostsService } from './posts.service.js';

const OUR_PHOTO =
  'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/items/a.jpg';
const OTHER_CLOUD =
  'https://res.cloudinary.com/other-cloud/image/upload/v1/shoppa/items/a.jpg';

const body = (change: Partial<CreatePostBody> = {}): CreatePostBody => ({
  category: 'Grocery (food stuffs)',
  note: 'Help me blend the pepper all together',
  budget: 50_000,
  paymentType: 'TWO_INSTALMENTS',
  deliveryAddress: 'Ikeja City Mall, Alausa, Ikeja, Lagos',
  items: [{ name: 'Tomatoes', imageUrl: OUR_PHOTO }, { name: 'Prawns' }],
  ...change,
});

describe('PostsService.create', () => {
  let prisma: FakePrisma;
  let service: PostsService;
  let buyerId: string;

  beforeEach(async () => {
    prisma = createFakePrisma();
    // The real link check, with the test cloud name.
    const cloudinary = new CloudinaryService(
      new ConfigService({ CLOUDINARY_URL: 'cloudinary://k:s@demo-cloud' }),
    );
    service = new PostsService(prisma as unknown as PrismaService, cloudinary);
    buyerId = (
      await prisma.user.create({
        data: {
          firstName: 'Ada',
          lastName: 'Obi',
          email: 'ada@mail.com',
          phone: '+2348031234567',
          passwordHash: 'hash',
          avatarUrl: null,
        },
      })
    ).id;
  });

  it('saves the post for the buyer, budget in kobo, items in order, 2 instalments', async () => {
    const post = await service.create(buyerId, body());

    expect(post).toMatchObject({
      category: 'Grocery (food stuffs)',
      budgetAmount: 5_000_000,
      currency: 'NGN',
      paymentType: 'TWO_INSTALMENTS',
      status: 'OPEN',
      instalments: [
        { position: 1, amount: 2_500_000 },
        { position: 2, amount: 2_500_000 },
      ],
      items: [
        { name: 'Tomatoes', imageUrl: OUR_PHOTO, position: 0 },
        { name: 'Prawns', imageUrl: null, position: 1 },
      ],
    });
    expect(typeof post.createdAt).toBe('string');
    expect(prisma.posts).toHaveLength(1);
    expect(prisma.posts[0].buyerId).toBe(buyerId);
  });

  it('saves no instalment rows for a full payment', async () => {
    const post = await service.create(buyerId, body({ paymentType: 'FULL' }));
    expect(post.instalments).toEqual([]);
  });

  it('puts the extra kobo on the earliest payments for 3 instalments', async () => {
    const post = await service.create(
      buyerId,
      body({ paymentType: 'THREE_INSTALMENTS' }),
    );
    expect(post.instalments.map((i) => i.amount)).toEqual([
      1_666_667, 1_666_667, 1_666_666,
    ]);
  });

  it('refuses a photo link from another Cloudinary account and saves nothing', async () => {
    const error = await service
      .create(
        buyerId,
        body({
          items: [{ name: 'Rice' }, { name: 'Beans', imageUrl: OTHER_CLOUD }],
        }),
      )
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      message: ['Add the photo again.'],
      fields: { 'items.1.imageUrl': 'Add the photo again.' },
    });
    expect(prisma.posts).toHaveLength(0);
  });

  it('treats a buyer whose account is gone as signed out', async () => {
    await expect(
      service.create('00000000-0000-0000-0000-000000000000', body()),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
