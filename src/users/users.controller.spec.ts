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
 * PATCH /users/me over HTTP, with the real pipes, guard and filter; the
 * database is in memory and Cloudinary is mocked.
 */
const FIXTURES = new URL('../../test/fixtures/', import.meta.url);
const fixture = (name: string) =>
  new URL(name, FIXTURES).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const NEW_AVATAR = 'https://res.cloudinary.com/demo/shoppa/avatars/new.png';

describe('Profile routes (HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: FakePrisma;
  const uploadAvatar = vi.fn();

  beforeEach(async () => {
    prisma = createFakePrisma();
    uploadAvatar.mockReset().mockResolvedValue(NEW_AVATAR);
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

  const patch = (token: string) =>
    server().patch('/users/me').auth(token, { type: 'bearer' });

  it('needs a signed-in user (401)', async () => {
    await server().patch('/users/me').field('firstName', 'Ada').expect(401);
  });

  it('saves trimmed names and a lowercased email from a multipart form', async () => {
    const token = await signUp('08031234567', 'ada@mail.com');
    const res = await patch(token)
      .field('firstName', '  Adaeze ')
      .field('email', ' Adaeze@Mail.COM ')
      .expect(200);
    expect(res.body.user).toMatchObject({
      firstName: 'Adaeze',
      lastName: 'Obi',
      email: 'adaeze@mail.com',
      phone: '+2348031234567',
    });
    expect(res.body.user).not.toHaveProperty('passwordHash');
    const me = await server()
      .get('/users/me')
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(me.body.user.firstName).toBe('Adaeze');
  });

  it('does not change the phone number', async () => {
    const token = await signUp('08031234567', 'ada@mail.com');
    const res = await patch(token)
      .field('phone', '08099999999')
      .field('lastName', 'Okafor')
      .expect(200);
    expect(res.body.user.phone).toBe('+2348031234567');
  });

  it('uploads a new photo', async () => {
    const token = await signUp('08031234567', 'ada@mail.com');
    const res = await patch(token)
      .attach('avatar', fixture('avatar.png'))
      .expect(200);
    expect(uploadAvatar).toHaveBeenCalledOnce();
    expect(res.body.user.avatarUrl).toBe(NEW_AVATAR);
  });

  it('refuses a file that is not PNG or JPEG (400)', async () => {
    const token = await signUp('08031234567', 'ada@mail.com');
    const res = await patch(token)
      .attach('avatar', fixture('not-an-image.gif'))
      .expect(400);
    expect(res.body.message).toEqual(['Choose a PNG or JPEG image.']);
    expect(uploadAvatar).not.toHaveBeenCalled();
  });

  it('answers 409 on the email field for another account email', async () => {
    await signUp('08031234567', 'ada@mail.com');
    const token = await signUp('08037654321', 'chioma@mail.com');
    const res = await patch(token)
      .field('email', 'ADA@mail.com')
      .attach('avatar', fixture('avatar.png'))
      .expect(409);
    expect(res.body.fields).toEqual({
      email: 'This email address already has an account.',
    });
    expect(uploadAvatar).not.toHaveBeenCalled();
  });

  it('lets the user keep their own email', async () => {
    const token = await signUp('08031234567', 'ada@mail.com');
    await patch(token).field('email', 'ada@mail.com').expect(200);
  });

  it('refuses a blank name with the field rule (400)', async () => {
    const token = await signUp('08031234567', 'ada@mail.com');
    const res = await patch(token).field('firstName', '   ').expect(400);
    expect(JSON.stringify(res.body)).toContain('Enter your first name.');
  });

  it('refuses an empty update (400)', async () => {
    const token = await signUp('08031234567', 'ada@mail.com');
    const res = await patch(token).send({}).expect(400);
    expect(res.body.message).toBe('Change something to save.');
  });
});
