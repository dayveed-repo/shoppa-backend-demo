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
import { CloudinaryService } from '../uploads/cloudinary.service.js';

/**
 * The auth and user routes over HTTP, with the real pipes, guards, filter
 * and rate limit; the database is in memory and Cloudinary is mocked.
 * Covers status codes, multipart parsing, messages and the 5-a-minute limit.
 */
const FIXTURES = new URL('../../test/fixtures/', import.meta.url);
const fixture = (name: string) =>
  new URL(name, FIXTURES).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const AVATAR_URL = 'https://res.cloudinary.com/demo/shoppa/avatars/a.png';

describe('Auth routes (HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;
  const uploadAvatar = vi.fn();

  beforeEach(async () => {
    prisma = createFakePrisma();
    uploadAvatar.mockReset().mockResolvedValue(AVATAR_URL);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(CloudinaryService)
      .useValue({ uploadAvatar })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const server = () => request(app.getHttpServer());
  const post = (path: string, body: object) => server().post(path).send(body);

  async function signupToken(phone = '08031234567') {
    const res = await post('/auth/otp/verify', {
      phone,
      code: '123456',
    }).expect(200);
    return res.body.signupToken as string;
  }

  /** Builds the multipart request without sending it, so callers can add fields. */
  function registerWith(
    token: string,
    fields: Record<string, string> = {},
    avatar?: string,
  ) {
    const req = server()
      .post('/auth/register')
      .field('signupToken', token)
      .field('firstName', fields.firstName ?? '  Ada ')
      .field('lastName', fields.lastName ?? 'Obi')
      .field('email', fields.email ?? ' Ada@Mail.COM ')
      .field('password', fields.password ?? 'Password1');
    return avatar ? req.attach('avatar', fixture(avatar)) : req;
  }

  describe('phone verification', () => {
    it('POST /auth/otp/request answers 200 for a free number', async () => {
      await post('/auth/otp/request', { phone: ' 0803 123 4567 ' })
        .expect(200)
        .expect({ expiresInSeconds: 30 });
    });

    it('answers 400 with a plain message for a bad number', async () => {
      const res = await post('/auth/otp/request', { phone: '0803' }).expect(
        400,
      );
      expect(res.body).toMatchObject({
        message: ['Enter a valid Nigerian phone number.'],
        fields: { phone: 'Enter a valid Nigerian phone number.' },
      });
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

  describe('POST /auth/register', () => {
    it('creates the account (trimmed, lowercased, E.164) with a photo and returns tokens', async () => {
      const res = await registerWith(
        await signupToken(),
        {},
        'avatar.png',
      ).expect(201);
      expect(res.body.user).toMatchObject({
        firstName: 'Ada',
        email: 'ada@mail.com',
        phone: '+2348031234567',
        avatarUrl: AVATAR_URL,
        goal: 'BUY',
      });
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(res.body).toEqual(
        expect.objectContaining({
          accessToken: expect.any(String),
          refreshToken: expect.any(String),
        }),
      );
      expect(uploadAvatar).toHaveBeenCalledTimes(1);
    });

    it('works without a photo', async () => {
      const res = await registerWith(await signupToken()).expect(201);
      expect(res.body.user.avatarUrl).toBeNull();
    });

    it('refuses a GIF with 400 "Choose a PNG or JPEG image."', async () => {
      const res = await registerWith(
        await signupToken(),
        {},
        'not-an-image.gif',
      ).expect(400);
      expect(res.body.message).toEqual(['Choose a PNG or JPEG image.']);
      expect(res.body.fields).toEqual({
        avatar: 'Choose a PNG or JPEG image.',
      });
      expect(prisma.users).toHaveLength(0);
    });

    it('refuses a weak password with the rule it breaks', async () => {
      const res = await registerWith(await signupToken(), {
        password: 'password1',
      }).expect(400);
      expect(res.body.fields).toEqual({
        password: 'Your password needs at least 1 uppercase letter.',
      });
    });

    it('registers a shopper when goal is EARN', async () => {
      const res = await registerWith(await signupToken())
        .field('goal', 'EARN')
        .expect(201);
      expect(res.body.user.goal).toBe('EARN');
      expect(prisma.users[0].goal).toBe('EARN');
    });

    it('defaults the goal to BUY when none is sent', async () => {
      const res = await registerWith(await signupToken()).expect(201);
      expect(res.body.user.goal).toBe('BUY');
    });

    it('refuses a goal other than BUY or EARN', async () => {
      const res = await registerWith(await signupToken())
        .field('goal', 'SELL')
        .expect(400);
      expect(res.body.fields.goal).toBe('Choose a goal of BUY or EARN.');
    });

    it('refuses without a valid sign-up pass (401)', async () => {
      await registerWith('forged').expect(401);
    });

    it('answers 409 naming email when the email is taken', async () => {
      await registerWith(await signupToken()).expect(201);
      const res = await registerWith(await signupToken('08039999999')).expect(
        409,
      );
      expect(res.body).toMatchObject({
        message: 'This email address already has an account.',
        fields: { email: 'This email address already has an account.' },
      });
    });
  });

  describe('log in, refresh, log out, me', () => {
    beforeEach(async () => {
      await registerWith(await signupToken()).expect(201);
    });

    const login = (phone = '+234 803 123 4567', password = 'Password1') =>
      post('/auth/login', { phone, password });

    it('logs in with phone (any spelling) and password', async () => {
      const res = await login().expect(200);
      expect(res.body.user.phone).toBe('+2348031234567');
    });

    // Real password checks: slow, like the rate-limit test below.
    it('answers a wrong password and an unknown number with the same 401', async () => {
      const wrong = await login(undefined, 'Password2').expect(401);
      const unknown = await login('08039999999').expect(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.message).toBe('Phone number or password is incorrect.');
    }, 15_000);

    // Five real password checks: slow on purpose, so it gets more than the
    // default 5 seconds when the whole suite runs at once.
    it('allows 5 log-in attempts a minute, then answers 429', async () => {
      for (let i = 0; i < 5; i++)
        await login(undefined, 'Password2').expect(401);
      await login().expect(429);
    }, 15_000);

    it('GET /users/me needs a token, and returns the user with one', async () => {
      await server().get('/users/me').expect(401);
      const { accessToken } = (await login().expect(200)).body;
      const res = await server()
        .get('/users/me')
        .auth(accessToken, { type: 'bearer' })
        .expect(200);
      expect(res.body.user).toMatchObject({
        firstName: 'Ada',
        email: 'ada@mail.com',
      });
    });

    it('refresh rotates the pair; the old refresh token then fails', async () => {
      const { refreshToken } = (await login().expect(200)).body;
      const res = await post('/auth/refresh', { refreshToken }).expect(200);
      expect(res.body.refreshToken).not.toBe(refreshToken);
      await server()
        .get('/users/me')
        .auth(res.body.accessToken, { type: 'bearer' })
        .expect(200);
      const reused = await post('/auth/refresh', { refreshToken }).expect(401);
      expect(reused.body.message).toBe(
        'Your session has ended. Please log in again.',
      );
    });

    it('logout revokes the refresh token', async () => {
      const { accessToken, refreshToken } = (await login().expect(200)).body;
      await server()
        .post('/auth/logout')
        .auth(accessToken, { type: 'bearer' })
        .send({ refreshToken })
        .expect(204);
      await post('/auth/refresh', { refreshToken }).expect(401);
    });

    it('logout needs an access token', async () => {
      await post('/auth/logout', { refreshToken: 'x' }).expect(401);
    });
  });

  it('GET /health stays public', async () => {
    await server().get('/health').expect(200);
  });
});
