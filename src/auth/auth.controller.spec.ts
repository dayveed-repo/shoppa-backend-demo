import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * The code routes over HTTP, with the real pipe, filter and rate limit and
 * the database replaced. Covers what the service tests can't: status codes,
 * validation messages, phone normalisation and the 5-a-minute limit.
 */
describe('AuthController (HTTP)', () => {
  let app: INestApplication<App>;
  const findUnique = vi.fn();

  beforeEach(async () => {
    process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/unused';
    process.env.JWT_SIGNUP_SECRET = 'signup-secret-signup-secret-signup-secret';
    process.env.OTP_CODE = '123456';
    findUnique.mockReset().mockResolvedValue(null);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({ user: { findUnique } })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const post = (path: string, body: object) =>
    request(app.getHttpServer()).post(path).send(body);

  it('POST /auth/otp/request answers 200 and looks up the E.164 number', async () => {
    await post('/auth/otp/request', { phone: ' 0803 123 4567 ' })
      .expect(200)
      .expect({ expiresInSeconds: 30 });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { phone: '+2348031234567' } }),
    );
  });

  it('answers 400 with a plain message for a bad number', async () => {
    const res = await post('/auth/otp/request', { phone: '0803' }).expect(400);
    expect(res.body).toMatchObject({
      message: ['Enter a valid Nigerian phone number.'],
      fields: { phone: 'Enter a valid Nigerian phone number.' },
    });
  });

  it('answers 409 for a number that already has an account', async () => {
    findUnique.mockResolvedValue({ id: 'u1' });
    const res = await post('/auth/otp/request', {
      phone: '08031234567',
    }).expect(409);
    expect(res.body.message).toBe(
      'This phone number already has an account. Log in instead.',
    );
  });

  it('POST /auth/otp/verify returns a sign-up pass for the right code', async () => {
    const res = await post('/auth/otp/verify', {
      phone: '08031234567',
      code: '123456',
    }).expect(200);
    expect(res.body.signupToken).toEqual(expect.any(String));
  });

  it('answers 401 "Incorrect code." for a wrong code', async () => {
    const res = await post('/auth/otp/verify', {
      phone: '08031234567',
      code: '000000',
    }).expect(401);
    expect(res.body.message).toBe('Incorrect code.');
  });

  it('allows 5 code requests a minute, then answers 429', async () => {
    for (let i = 0; i < 5; i++) {
      await post('/auth/otp/request', { phone: '08031234567' }).expect(200);
    }
    await post('/auth/otp/request', { phone: '08031234567' }).expect(429);
  });
});
