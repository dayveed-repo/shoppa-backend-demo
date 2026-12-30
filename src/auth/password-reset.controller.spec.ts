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
 * Forgot password while signed in, over HTTP with the real pipes, guard,
 * filter and token services; the database is in memory.
 */
describe('Password reset routes (HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;

  beforeEach(async () => {
    prisma = createFakePrisma();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(CloudinaryService)
      .useValue({ uploadAvatar: vi.fn() })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const server = () => request(app.getHttpServer());
  const post = (path: string, token: string, body: object = {}) =>
    server().post(path).auth(token, { type: 'bearer' }).send(body);

  interface Session {
    accessToken: string;
    refreshToken: string;
  }

  /** Signs up through the real routes; returns the first phone's tokens. */
  async function signUp(phone = '08031234567', email = 'ada@mail.com') {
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
    return res.body as Session;
  }

  const logIn = (password: string, phone = '08031234567') =>
    server().post('/auth/login').send({ phone, password });

  async function resetToken(session: Session): Promise<string> {
    const res = await post('/me/password/verify', session.accessToken, {
      code: '123456',
    }).expect(200);
    return res.body.resetToken as string;
  }

  it('needs a signed-in user on every route (401)', async () => {
    await server().post('/me/password/code').expect(401);
    await server()
      .post('/me/password/verify')
      .send({ code: '123456' })
      .expect(401);
    await server()
      .post('/me/password')
      .send({ resetToken: 'x', password: 'NewPassword1' })
      .expect(401);
  });

  it('requests a code', async () => {
    const { accessToken } = await signUp();
    await post('/me/password/code', accessToken)
      .expect(200)
      .expect({ expiresInSeconds: 30 });
  });

  it('refuses a wrong code (401) and a badly formed one (400)', async () => {
    const { accessToken } = await signUp();
    const wrong = await post('/me/password/verify', accessToken, {
      code: '000000',
    }).expect(401);
    expect(wrong.body.message).toBe('Incorrect code.');
    const bad = await post('/me/password/verify', accessToken, {
      code: '12',
    }).expect(400);
    expect(JSON.stringify(bad.body)).toContain('Enter the 6-digit code.');
  });

  it('sets the new password, keeps this phone signed in and signs out the others', async () => {
    const phoneA = await signUp();
    const phoneB = (await logIn('Password1').expect(200)).body as Session;
    const pass = await resetToken(phoneA);

    const res = await post('/me/password', phoneA.accessToken, {
      resetToken: pass,
      password: ' NewPassword1 ',
    }).expect(200);
    expect(res.body).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
    });

    await logIn('Password1').expect(401);
    await logIn('NewPassword1').expect(200);

    for (const old of [phoneA.refreshToken, phoneB.refreshToken]) {
      await server()
        .post('/auth/refresh')
        .send({ refreshToken: old })
        .expect(401);
    }
    await server()
      .post('/auth/refresh')
      .send({ refreshToken: res.body.refreshToken })
      .expect(200);
    await server()
      .get('/users/me')
      .auth(res.body.accessToken, { type: 'bearer' })
      .expect(200);
    // Several argon2 hashes: slow when every suite runs at once.
  }, 20_000);

  it('allows the same password as before', async () => {
    const session = await signUp();
    await post('/me/password', session.accessToken, {
      resetToken: await resetToken(session),
      password: 'Password1',
    }).expect(200);
  });

  it('refuses a pass the second time', async () => {
    const session = await signUp();
    const pass = await resetToken(session);
    const first = await post('/me/password', session.accessToken, {
      resetToken: pass,
      password: 'NewPassword1',
    }).expect(200);
    const again = await post('/me/password', first.body.accessToken, {
      resetToken: pass,
      password: 'OtherPassword1',
    }).expect(401);
    expect(again.body.message).toBe(
      'Your code has expired. Request a new one.',
    );
    await logIn('NewPassword1').expect(200);
  });

  it('refuses another user’s pass', async () => {
    const ada = await signUp();
    const chioma = await signUp('08037654321', 'chioma@mail.com');
    const res = await post('/me/password', chioma.accessToken, {
      resetToken: await resetToken(ada),
      password: 'NewPassword1',
    }).expect(401);
    expect(res.body.message).toBe('Your code has expired. Request a new one.');
  });

  it('refuses an access token used as a pass, and a pass used to sign in', async () => {
    const session = await signUp();
    await post('/me/password', session.accessToken, {
      resetToken: session.accessToken,
      password: 'NewPassword1',
    }).expect(401);
    const pass = await resetToken(session);
    await server().get('/users/me').auth(pass, { type: 'bearer' }).expect(401);
  });

  it('checks the password rules (400) without using up the pass', async () => {
    const session = await signUp();
    const pass = await resetToken(session);
    const res = await post('/me/password', session.accessToken, {
      resetToken: pass,
      password: 'short',
    }).expect(400);
    expect(JSON.stringify(res.body)).toContain(
      'Your password needs at least 8 characters.',
    );
    await post('/me/password', session.accessToken, {
      resetToken: pass,
      password: 'NewPassword1',
    }).expect(200);
  });
});
