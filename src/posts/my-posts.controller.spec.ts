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

/** GET /me/posts and /me/posts/:id over HTTP, with the real guard and pipe. */
const post = {
  category: 'Grocery (food stuffs)',
  note: 'Pick firm, ripe ones.',
  budget: 50_000,
  paymentType: 'FULL',
  deliveryAddress: 'National Theatre, Iganmu, Lagos',
  items: [{ name: 'Tomatoes' }],
};

describe('My posts routes (HTTP)', () => {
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

  async function signedInBuyer(phone: string) {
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

  const server = () => request(app.getHttpServer());
  const createPost = (auth: string) =>
    server().post('/posts').set('Authorization', auth).send(post).expect(201);

  it('lists the buyer’s posts with paging details', async () => {
    const ada = await signedInBuyer('+2348031234567');
    const bola = await signedInBuyer('+2348031234568');
    await createPost(ada);
    await createPost(ada);
    await createPost(bola);

    const res = await server()
      .get('/me/posts?limit=1&page=2')
      .set('Authorization', ada)
      .expect(200);

    expect(res.body).toMatchObject({
      page: 2,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    expect(res.body.posts).toEqual([
      expect.objectContaining({
        category: 'Grocery (food stuffs)',
        itemCount: 1,
        status: 'OPEN',
      }),
    ]);
  });

  it('uses page 1 and 20 a page by default', async () => {
    const ada = await signedInBuyer('+2348031234567');
    const res = await server()
      .get('/me/posts')
      .set('Authorization', ada)
      .expect(200);
    expect(res.body).toEqual({
      posts: [],
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
    });
  });

  it('filters by status', async () => {
    const ada = await signedInBuyer('+2348031234567');
    await createPost(ada);
    const res = await server()
      .get('/me/posts?status=COMPLETED')
      .set('Authorization', ada)
      .expect(200);
    expect(res.body.total).toBe(0);
  });

  it.each([
    [
      'status=DONE',
      'status',
      'Choose a status of OPEN, IN_PROGRESS or COMPLETED.',
    ],
    ['page=0', 'page', 'Page must be 1 or more.'],
    ['page=two', 'page', 'Page must be a whole number.'],
    ['limit=51', 'limit', 'Limit can be at most 50.'],
  ])(
    'refuses ?%s with a message for that field',
    async (query, field, message) => {
      const ada = await signedInBuyer('+2348031234567');
      const res = await server()
        .get(`/me/posts?${query}`)
        .set('Authorization', ada)
        .expect(400);
      expect(res.body.fields[field]).toBe(message);
    },
  );

  it('opens one of the buyer’s posts in full', async () => {
    const ada = await signedInBuyer('+2348031234567');
    const created = (await createPost(ada)).body.post;

    const res = await server()
      .get(`/me/posts/${created.id}`)
      .set('Authorization', ada)
      .expect(200);

    expect(res.body).toEqual({ post: created });
  });

  it('answers 404 for another buyer’s post and for a bad id', async () => {
    const ada = await signedInBuyer('+2348031234567');
    const bola = await signedInBuyer('+2348031234568');
    const theirs = (await createPost(bola)).body.post;

    for (const id of [theirs.id, 'not-an-id']) {
      const res = await server()
        .get(`/me/posts/${id}`)
        .set('Authorization', ada)
        .expect(404);
      expect(res.body.message).toBe('Post not found.');
    }
  });

  it.each(['/me/posts', '/me/posts/6f1c2a40-1111-4a7e-9a52-0b6f3c1e2d4f'])(
    'needs a sign-in for %s',
    async (path) => {
      await server().get(path).expect(401);
    },
  );
});
