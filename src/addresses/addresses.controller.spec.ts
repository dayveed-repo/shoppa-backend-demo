import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ADDRESS_MESSAGES } from './addresses.schemas.js';
import {
  ADDRESS_NOT_FOUND,
  REPEAT_ADDRESS_MESSAGE,
} from './addresses.service.js';

/** /me/addresses over HTTP with the real pipes, guard and filter. */
describe('Address routes (HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;

  beforeEach(async () => {
    prisma = createFakePrisma();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const server = () => request(app.getHttpServer());

  /** Signs up through the real routes and returns the access token. */
  async function signUp(phone: string, email: string): Promise<string> {
    const verified = await server()
      .post('/auth/otp/verify')
      .send({ phone, code: '123456' })
      .expect(200);
    const res = await server()
      .post('/auth/register')
      .field('signupToken', verified.body.signupToken)
      .field('firstName', 'Ada')
      .field('lastName', 'Obi')
      .field('email', email)
      .field('password', 'Password1')
      .expect(201);
    return res.body.accessToken as string;
  }

  const add = (token: string, address: unknown) =>
    server()
      .post('/me/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({ address });

  it('refuses every route when signed out', async () => {
    await server().get('/me/addresses').expect(401);
    await server().post('/me/addresses').send({ address: 'Ikeja' }).expect(401);
    await server()
      .delete('/me/addresses/00000000-0000-4000-8000-000000000000')
      .expect(401);
  });

  it('adds, lists and removes an address', async () => {
    const token = await signUp('+2348031111111', 'ada@example.com');

    const added = await add(token, '  12  Allen Avenue, Ikeja ').expect(201);
    expect(added.body).toEqual({
      address: {
        id: expect.any(String),
        address: '12 Allen Avenue, Ikeja',
        createdAt: expect.any(String),
      },
    });

    const list = await server()
      .get('/me/addresses')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(list.body).toEqual({
      addresses: [added.body.address],
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });

    const removed = await server()
      .delete(`/me/addresses/${added.body.address.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    expect(removed.text).toBe('');

    const again = await server()
      .delete(`/me/addresses/${added.body.address.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    expect(again.body.message).toBe(ADDRESS_NOT_FOUND);
  });

  it('puts text errors under the address field', async () => {
    const token = await signUp('+2348031111111', 'ada@example.com');
    const res = await add(token, 'Ikej').expect(400);
    expect(res.body.fields).toEqual({ address: ADDRESS_MESSAGES.tooShort });
    const missing = await add(token, undefined).expect(400);
    expect(missing.body.fields).toEqual({ address: ADDRESS_MESSAGES.empty });
  });

  it('answers a repeat with 409 under the address field', async () => {
    const token = await signUp('+2348031111111', 'ada@example.com');
    await add(token, '12 Allen Avenue').expect(201);
    const res = await add(token, '12 ALLEN  avenue').expect(409);
    expect(res.body).toMatchObject({
      message: REPEAT_ADDRESS_MESSAGE,
      fields: { address: REPEAT_ADDRESS_MESSAGE },
    });
  });

  it('never shows or removes another person’s addresses', async () => {
    const ada = await signUp('+2348031111111', 'ada@example.com');
    const ben = await signUp('+2348032222222', 'ben@example.com');
    const bens = await add(ben, '5 Bode Thomas Street').expect(201);

    const list = await server()
      .get('/me/addresses')
      .set('Authorization', `Bearer ${ada}`)
      .expect(200);
    expect(list.body.total).toBe(0);

    await server()
      .delete(`/me/addresses/${bens.body.address.id}`)
      .set('Authorization', `Bearer ${ada}`)
      .expect(404);
  });

  it('checks paging and ids', async () => {
    const token = await signUp('+2348031111111', 'ada@example.com');
    await server()
      .get('/me/addresses?limit=51')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    await server()
      .delete('/me/addresses/not-an-id')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });
});
