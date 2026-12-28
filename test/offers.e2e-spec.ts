import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { createE2eApp, emptyTables } from './e2e-support/e2e-app.js';

/**
 * Critical flow (prompts/04-offers.md): a shopper signs up through the API
 * with goal EARN, makes an offer on a buyer's post, and the buyer lists it.
 * Real app, real Postgres (the throwaway database).
 */
const CODE = '123456'; // OTP_CODE in test/setup-env.ts

interface Person {
  phone: string;
  email: string;
  firstName: string;
  lastName: string;
  goal?: 'BUY' | 'EARN';
}

describe('Offers on a post (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let buyer: string;
  let postId: string;

  beforeAll(async () => {
    ({ app, prisma } = await createE2eApp());
  });

  beforeEach(async () => {
    await emptyTables(prisma);
    buyer = await signUp({
      phone: '08031234567',
      email: 'ada@mail.com',
      firstName: 'Ada',
      lastName: 'Obi',
    });
    postId = await makePost(buyer);
  });

  afterAll(async () => {
    await app.close();
  });

  const api = () => request(app.getHttpServer());

  /** Signs someone up through the real routes; returns the Authorization header. */
  async function signUp(person: Person): Promise<string> {
    await api()
      .post('/auth/otp/request')
      .send({ phone: person.phone })
      .expect(200);
    const verified = await api()
      .post('/auth/otp/verify')
      .send({ phone: person.phone, code: CODE })
      .expect(200);
    const req = api()
      .post('/auth/register')
      .field('signupToken', verified.body.signupToken)
      .field('firstName', person.firstName)
      .field('lastName', person.lastName)
      .field('email', person.email)
      .field('password', 'Password1');
    const registered = await (
      person.goal ? req.field('goal', person.goal) : req
    ).expect(201);
    return `Bearer ${registered.body.accessToken}`;
  }

  const shopper = (n: number, firstName: string, lastName: string) =>
    signUp({
      phone: `0803123460${n}`,
      email: `shopper${n}@mail.com`,
      firstName,
      lastName,
      goal: 'EARN',
    });

  async function makePost(auth: string): Promise<string> {
    const res = await api()
      .post('/posts')
      .set('Authorization', auth)
      .send({
        category: 'Grocery (food stuffs)',
        note: 'Pick firm, ripe ones.',
        budget: 50_000,
        paymentType: 'FULL',
        deliveryAddress: 'National Theatre, Iganmu, Lagos',
        items: [{ name: 'Tomatoes' }],
      })
      .expect(201);
    return res.body.post.id;
  }

  const offer = (auth: string, id = postId, price = 48_500) =>
    api()
      .post(`/posts/${id}/offers`)
      .set('Authorization', auth)
      .send({ price, message: ' I can get all of these from Mile 12 today. ' });

  const list = (auth: string, query = '') =>
    api().get(`/me/posts/${postId}/offers${query}`).set('Authorization', auth);

  it('a shopper offers and the buyer sees it, with its conversation saved', async () => {
    const adamu = await shopper(1, 'Adamu', 'Garbinus');
    const made = await offer(adamu).expect(201);

    expect(made.body.offer).toMatchObject({
      postId,
      priceAmount: 4_850_000,
      currency: 'NGN',
      status: 'PENDING',
    });

    // What Postgres holds: the offer, its conversation and the first message.
    const row = await prisma.offer.findUniqueOrThrow({
      where: { id: made.body.offer.id },
      include: {
        shopper: { select: { goal: true, phone: true } },
        conversation: { include: { messages: true } },
      },
    });
    expect(row.shopper).toEqual({ goal: 'EARN', phone: '+2348031234601' });
    expect(row.conversation?.id).toBe(made.body.offer.conversationId);
    const buyerRow = await prisma.user.findUniqueOrThrow({
      where: { phone: '+2348031234567' },
    });
    expect(row.conversation).toMatchObject({
      postId,
      buyerId: buyerRow.id,
      shopperId: row.shopperId,
    });
    expect(row.conversation?.messages).toEqual([
      expect.objectContaining({
        senderId: row.shopperId,
        body: 'I can get all of these from Mile 12 today.',
      }),
    ]);

    const res = await list(buyer).expect(200);
    expect(res.body).toMatchObject({ total: 1, totalPages: 1, page: 1 });
    expect(res.body.offers).toEqual([
      expect.objectContaining({
        id: made.body.offer.id,
        priceAmount: 4_850_000,
        conversationId: made.body.offer.conversationId,
        shopper: expect.objectContaining({ name: 'Adamu G.' }),
      }),
    ]);
    expect(JSON.stringify(res.body)).not.toContain('Garbinus');
  });

  it('pages through offers from three shoppers, newest first', async () => {
    const names = [
      ['Adamu', 'Garbinus'],
      ['Chioma', 'Nwosu'],
      ['Tunde', 'Bello'],
    ];
    for (const [i, [first, last]] of names.entries()) {
      await offer(await shopper(i + 1, first, last), postId, 45_000 + i).expect(
        201,
      );
    }

    const page1 = await list(buyer, '?limit=2').expect(200);
    const page2 = await list(buyer, '?limit=2&page=2').expect(200);

    expect(page1.body).toMatchObject({ total: 3, totalPages: 2 });
    expect(
      [...page1.body.offers, ...page2.body.offers].map(
        (o: { shopper: { name: string } }) => o.shopper.name,
      ),
    ).toEqual(['Tunde B.', 'Chioma N.', 'Adamu G.']);
  });

  it('refuses an offer on your own post, a repeat and a completed post', async () => {
    const own = await offer(buyer).expect(403);
    expect(own.body.message).toBe("You can't make an offer on your own post.");

    const adamu = await shopper(1, 'Adamu', 'Garbinus');
    await offer(adamu).expect(201);
    const repeat = await offer(adamu).expect(409);
    expect(repeat.body.message).toBe(
      "You've already made an offer on this post.",
    );

    const closed = await makePost(buyer);
    await prisma.post.update({
      where: { id: closed },
      data: { status: 'COMPLETED' },
    });
    const done = await offer(adamu, closed).expect(409);
    expect(done.body.message).toBe("This post isn't taking offers.");

    expect(await prisma.offer.count()).toBe(1);
    expect(await prisma.conversation.count()).toBe(1);
    expect(await prisma.message.count()).toBe(1);
  });

  it('shows the offers only to the post’s owner', async () => {
    const adamu = await shopper(1, 'Adamu', 'Garbinus');
    await offer(adamu).expect(201);
    const otherBuyer = await signUp({
      phone: '08031234599',
      email: 'bola@mail.com',
      firstName: 'Bola',
      lastName: 'Ade',
    });

    for (const auth of [adamu, otherBuyer]) {
      const res = await list(auth).expect(404);
      expect(res.body.message).toBe('Post not found.');
    }
  });
});
