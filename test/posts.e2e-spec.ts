import type { INestApplication } from '@nestjs/common';
import { join } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import {
  FAKE_ITEM_IMAGE_URL,
  createE2eApp,
  emptyTables,
} from './e2e-support/e2e-app.js';

/**
 * Critical flow (AGENTS.md): a signed-in buyer uploads an item photo and
 * creates a post, through the real app and a real Postgres (the throwaway
 * database). Only Cloudinary uploads and the rate limit are swapped out.
 */
const PHOTO = join(import.meta.dirname, 'fixtures', 'avatar.png');
const CODE = '123456'; // OTP_CODE in test/setup-env.ts

describe('Create a post (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let uploadItemImage: ReturnType<typeof vi.fn>;
  let auth: string;

  beforeAll(async () => {
    ({ app, prisma, uploadItemImage } = await createE2eApp());
  });

  beforeEach(async () => {
    await emptyTables(prisma);
    uploadItemImage.mockClear();
    auth = await signUp('08031234567', 'ada@mail.com');
  });

  afterAll(async () => {
    await app.close();
  });

  const api = () => request(app.getHttpServer());

  /** Signs a buyer up through the real routes and returns the Authorization header. */
  async function signUp(phone: string, email: string): Promise<string> {
    await api().post('/auth/otp/request').send({ phone }).expect(200);
    const verified = await api()
      .post('/auth/otp/verify')
      .send({ phone, code: CODE })
      .expect(200);
    const registered = await api()
      .post('/auth/register')
      .field('signupToken', verified.body.signupToken)
      .field('firstName', 'Ada')
      .field('lastName', 'Obi')
      .field('email', email)
      .field('password', 'Password1')
      .expect(201);
    return `Bearer ${registered.body.accessToken}`;
  }

  const post = (body: object, header = auth) =>
    api().post('/posts').set('Authorization', header).send(body);

  const basePost = {
    category: 'Grocery (food stuffs)',
    note: ' Help me blend the pepper all together ',
    budget: 50_000,
    deliveryAddress:
      'Ikeja City Mall, 174/194 Obafemi Awolowo Way, Alausa, Ikeja, Lagos',
  };

  it('uploads an item photo, then posts with it in 2 instalments', async () => {
    const uploaded = await api()
      .post('/uploads/item-images')
      .set('Authorization', auth)
      .attach('image', PHOTO)
      .expect(201);
    expect(uploaded.body).toEqual({ url: FAKE_ITEM_IMAGE_URL });
    expect(uploadItemImage).toHaveBeenCalledTimes(1);

    const res = await post({
      ...basePost,
      paymentType: 'TWO_INSTALMENTS',
      items: [
        { name: 'Tomatoes', imageUrl: uploaded.body.url },
        { name: ' Prawns ' },
      ],
    }).expect(201);

    expect(res.body.post).toMatchObject({
      note: 'Help me blend the pepper all together',
      budgetAmount: 5_000_000,
      currency: 'NGN',
      paymentType: 'TWO_INSTALMENTS',
      status: 'OPEN',
      instalments: [
        { position: 1, amount: 2_500_000 },
        { position: 2, amount: 2_500_000 },
      ],
      items: [
        { name: 'Tomatoes', imageUrl: FAKE_ITEM_IMAGE_URL, position: 0 },
        { name: 'Prawns', imageUrl: null, position: 1 },
      ],
    });

    // What Postgres holds: the post for this buyer, its items and instalments.
    const row = await prisma.post.findUniqueOrThrow({
      where: { id: res.body.post.id },
      include: {
        buyer: { select: { phone: true } },
        items: { orderBy: { position: 'asc' } },
        instalments: { orderBy: { position: 'asc' } },
      },
    });
    expect(row.buyer.phone).toBe('+2348031234567');
    expect(row.budgetAmount).toBe(5_000_000);
    expect(row.items.map((i) => i.name)).toEqual(['Tomatoes', 'Prawns']);
    expect(row.instalments.map((i) => i.amount)).toEqual([
      2_500_000, 2_500_000,
    ]);
  });

  it('posts without photos as a full payment: no instalment rows', async () => {
    const res = await post({
      ...basePost,
      paymentType: 'FULL',
      items: [{ name: 'Rice' }],
    }).expect(201);

    expect(res.body.post.instalments).toEqual([]);
    expect(
      await prisma.postInstalment.count({
        where: { postId: res.body.post.id },
      }),
    ).toBe(0);
  });

  it('splits 3 instalments with the extra kobo on the earliest payments', async () => {
    const res = await post({
      ...basePost,
      paymentType: 'THREE_INSTALMENTS',
      items: [{ name: 'Rice' }],
    }).expect(201);

    const amounts = res.body.post.instalments.map(
      (i: { amount: number }) => i.amount,
    );
    expect(amounts).toEqual([1_666_667, 1_666_667, 1_666_666]);
  });

  it('refuses bad fields and saves nothing', async () => {
    const res = await post({
      ...basePost,
      note: 'x'.repeat(251),
      budget: 0,
      paymentType: 'FULL',
      items: [],
    }).expect(400);

    expect(res.body.fields).toEqual({
      note: 'Keep the note to 250 characters.',
      budget: 'Enter a budget of at least ₦1.',
      items: 'Add at least one item.',
    });
    expect(await prisma.post.count()).toBe(0);
  });

  it('refuses a photo link from another Cloudinary account', async () => {
    const res = await post({
      ...basePost,
      paymentType: 'FULL',
      items: [
        {
          name: 'Rice',
          imageUrl:
            'https://res.cloudinary.com/other-cloud/image/upload/v1/shoppa/items/a.jpg',
        },
      ],
    }).expect(400);

    expect(res.body.fields).toEqual({
      'items.0.imageUrl': 'Add the photo again.',
    });
    expect(await prisma.post.count()).toBe(0);
  });

  it('needs a signed-in buyer', async () => {
    await api()
      .post('/posts')
      .send({ ...basePost, paymentType: 'FULL', items: [{ name: 'Rice' }] })
      .expect(401);
    expect(await prisma.post.count()).toBe(0);
  });
});
