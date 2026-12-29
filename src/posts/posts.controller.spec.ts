import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import { AppModule } from '../app.module.js';
import { TokenService } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * POST /posts over HTTP with the real guards, validation pipe, rate limit and
 * Cloudinary link check (no upload happens here); the database is in memory.
 */
const OUR_PHOTO =
  'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/items/a.jpg';

const validPost = {
  category: ' Grocery (food stuffs) ',
  note: ' Help me blend the pepper all together ',
  budget: 50_000,
  paymentType: 'TWO_INSTALMENTS',
  deliveryAddress: ' Ikeja City Mall, Alausa, Ikeja, Lagos ',
  items: [{ name: ' Tomatoes ', imageUrl: OUR_PHOTO }, { name: 'Prawns' }],
};

describe('Post routes (HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;
  let tokens: TokenService;

  beforeEach(async () => {
    prisma = createFakePrisma();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    tokens = moduleRef.get(TokenService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function signedInBuyer(phone = '+2348031234567') {
    const user = await prisma.user.create({
      data: {
        firstName: 'Ada',
        lastName: 'Obi',
        email: `${phone}@mail.com`,
        phone,
        passwordHash: 'hash',
        avatarUrl: null,
      },
    });
    return `Bearer ${(await tokens.issue(user.id)).accessToken}`;
  }

  const createPost = (auth: string, body: object = validPost) =>
    request(app.getHttpServer())
      .post('/posts')
      .set('Authorization', auth)
      .send(body);

  it('creates a post: 201 with trimmed text, kobo amounts and instalments', async () => {
    const res = await createPost(await signedInBuyer()).expect(201);

    expect(res.body.post).toMatchObject({
      category: 'Grocery (food stuffs)',
      note: 'Help me blend the pepper all together',
      budgetAmount: 5_000_000,
      currency: 'NGN',
      paymentType: 'TWO_INSTALMENTS',
      deliveryAddress: 'Ikeja City Mall, Alausa, Ikeja, Lagos',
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
  });

  it('answers 200 with the first post when the same clientId is sent again', async () => {
    const auth = await signedInBuyer();
    const clientId = '7c8e2f5a-1b3d-4e6f-9a0b-2c4d6e8f0a1b';

    const first = await createPost(auth, { ...validPost, clientId }).expect(
      201,
    );
    const repeat = await createPost(auth, { ...validPost, clientId }).expect(
      200,
    );

    expect(repeat.body).toEqual(first.body);
    expect(prisma.posts).toHaveLength(1);
  });

  it('refuses a clientId that is not a UUID', async () => {
    const res = await createPost(await signedInBuyer(), {
      ...validPost,
      clientId: 'abc',
    }).expect(400);
    expect(res.body.fields).toEqual({ clientId: 'Send the post again.' });
    expect(prisma.posts).toHaveLength(0);
  });

  it('needs a signed-in user', async () => {
    await request(app.getHttpServer())
      .post('/posts')
      .send(validPost)
      .expect(401);
    expect(prisma.posts).toHaveLength(0);
  });

  it('answers 400 with a message under each bad field', async () => {
    const res = await createPost(await signedInBuyer(), {
      ...validPost,
      note: '',
      budget: 0,
      items: [],
    }).expect(400);

    expect(res.body.fields).toEqual({
      note: 'Add a note.',
      budget: 'Enter a budget of at least ₦1.',
      items: 'Add at least one item.',
    });
    expect(prisma.posts).toHaveLength(0);
  });

  it('refuses a photo link that is not one of our item photos', async () => {
    const res = await createPost(await signedInBuyer(), {
      ...validPost,
      items: [
        {
          name: 'Rice',
          imageUrl:
            'https://res.cloudinary.com/other-cloud/image/upload/shoppa/items/a.jpg',
        },
      ],
    }).expect(400);

    expect(res.body.fields).toEqual({
      'items.0.imageUrl': 'Add the photo again.',
    });
  });

  it('allows 10 posts a minute per user, then 429; another user is not held up', async () => {
    const first = await signedInBuyer();
    for (let i = 0; i < 10; i++) await createPost(first).expect(201);
    await createPost(first).expect(429);
    await createPost(await signedInBuyer('+2348031234568')).expect(201);
  });
});
