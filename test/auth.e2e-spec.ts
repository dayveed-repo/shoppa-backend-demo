import type { INestApplication } from '@nestjs/common';
import { join } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import {
  FAKE_AVATAR_URL,
  createE2eApp,
  emptyTables,
} from './e2e-support/e2e-app.js';

/**
 * Critical flows (AGENTS.md): sign-up and log in, through the real app and a
 * real Postgres (the throwaway database). Only Cloudinary and the rate limit
 * are swapped out.
 */
const AVATAR = join(import.meta.dirname, 'fixtures', 'avatar.png');
const CODE = '123456'; // OTP_CODE in test/setup-env.ts

describe('Sign-up and log in (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let uploadAvatar: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    ({ app, prisma, uploadAvatar } = await createE2eApp());
  });

  beforeEach(async () => {
    await emptyTables(prisma);
    uploadAvatar.mockClear();
  });

  afterAll(async () => {
    await app.close();
  });

  const api = () => request(app.getHttpServer());
  const json = (path: string, body: object) => api().post(path).send(body);

  /** Steps 1 and 2 of sign-up: request the code, verify it, return the pass. */
  async function verifyPhone(phone: string): Promise<string> {
    await json('/auth/otp/request', { phone }).expect(200);
    const res = await json('/auth/otp/verify', { phone, code: CODE }).expect(
      200,
    );
    return res.body.signupToken as string;
  }

  function register(signupToken: string, email: string, withPhoto = false) {
    const req = api()
      .post('/auth/register')
      .field('signupToken', signupToken)
      .field('firstName', '  Ada ')
      .field('lastName', ' Obi')
      .field('email', email)
      .field('password', 'Password1')
      .field('goal', 'BUY');
    return withPhoto ? req.attach('avatar', AVATAR) : req;
  }

  it('signs up with a photo, then logs in, refreshes and logs out', async () => {
    // Sign-up: phone typed the local way, email with capitals and spaces.
    const signupToken = await verifyPhone('0803 123 4567');
    const signedUp = await register(signupToken, ' Ada@Mail.COM ', true).expect(
      201,
    );
    expect(signedUp.body.user).toMatchObject({
      firstName: 'Ada',
      lastName: 'Obi',
      email: 'ada@mail.com',
      phone: '+2348031234567',
      avatarUrl: FAKE_AVATAR_URL,
      goal: 'BUY',
    });
    expect(uploadAvatar).toHaveBeenCalledTimes(1);

    // What Postgres holds: normalised fields, a hash, one refresh token (hashed).
    const row = await prisma.user.findUniqueOrThrow({
      where: { phone: '+2348031234567' },
      include: { refreshTokens: true },
    });
    expect(row.email).toBe('ada@mail.com');
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row.refreshTokens).toHaveLength(1);
    expect(row.refreshTokens[0].tokenHash).not.toBe(signedUp.body.refreshToken);

    // Log in with another spelling of the number.
    const loggedIn = await json('/auth/login', {
      phone: '+234 803 123 4567',
      password: 'Password1',
    }).expect(200);
    const { accessToken, refreshToken } = loggedIn.body;

    const me = await api()
      .get('/users/me')
      .auth(accessToken, { type: 'bearer' })
      .expect(200);
    expect(me.body.user.id).toBe(signedUp.body.user.id);

    // Refresh rotates: the new pair works, the old refresh token doesn't.
    const refreshed = await json('/auth/refresh', { refreshToken }).expect(200);
    await api()
      .get('/users/me')
      .auth(refreshed.body.accessToken, { type: 'bearer' })
      .expect(200);
    await json('/auth/refresh', { refreshToken }).expect(401);

    // Log out revokes the current refresh token.
    await api()
      .post('/auth/logout')
      .auth(refreshed.body.accessToken, { type: 'bearer' })
      .send({ refreshToken: refreshed.body.refreshToken })
      .expect(204);
    await json('/auth/refresh', {
      refreshToken: refreshed.body.refreshToken,
    }).expect(401);
  });

  it('signs up without a photo', async () => {
    const res = await register(
      await verifyPhone('08031234567'),
      'ada@mail.com',
    ).expect(201);
    expect(res.body.user.avatarUrl).toBeNull();
    expect(uploadAvatar).not.toHaveBeenCalled();
  });

  it('refuses a number that already has an account, at the first step', async () => {
    await register(await verifyPhone('08031234567'), 'ada@mail.com').expect(
      201,
    );
    const res = await json('/auth/otp/request', {
      phone: '+2348031234567',
    }).expect(409);
    expect(res.body.message).toBe(
      'This phone number already has an account. Log in instead.',
    );
  });

  it('refuses an email that already has an account, whatever its case', async () => {
    await register(await verifyPhone('08031234567'), 'ada@mail.com').expect(
      201,
    );
    const res = await register(
      await verifyPhone('08039999999'),
      ' ADA@mail.com',
      true,
    ).expect(409);
    expect(res.body.fields).toEqual({
      email: 'This email address already has an account.',
    });
    expect(uploadAvatar).not.toHaveBeenCalled();
    expect(await prisma.user.count()).toBe(1);
  });

  it('answers a wrong password and an unknown number the same way', async () => {
    await register(await verifyPhone('08031234567'), 'ada@mail.com').expect(
      201,
    );
    const wrong = await json('/auth/login', {
      phone: '08031234567',
      password: 'Password2',
    }).expect(401);
    const unknown = await json('/auth/login', {
      phone: '08039999999',
      password: 'Password1',
    }).expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('deleting a user removes their refresh tokens (cascade)', async () => {
    const res = await register(
      await verifyPhone('08031234567'),
      'ada@mail.com',
    ).expect(201);
    await prisma.user.delete({ where: { id: res.body.user.id } });
    expect(await prisma.refreshToken.count()).toBe(0);
    await json('/auth/refresh', {
      refreshToken: res.body.refreshToken,
    }).expect(401);
  });
});
