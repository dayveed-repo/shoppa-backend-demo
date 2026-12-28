import {
  ServiceUnavailableException,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createFakePrisma } from '../../test/support/fake-prisma.js';
import { AppModule } from '../app.module.js';
import { TokenService } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CloudinaryService,
  UPLOAD_FAILED_MESSAGE,
} from './cloudinary.service.js';

/**
 * POST /uploads/item-images and /uploads/message-image over HTTP with the real guards, pipes and rate
 * limit; Cloudinary is mocked.
 */
const FIXTURES = new URL('../../test/fixtures/', import.meta.url);
const fixture = (name: string) =>
  new URL(name, FIXTURES).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ITEM_URL =
  'https://res.cloudinary.com/demo/image/upload/v1/shoppa/items/a.jpg';
const MESSAGE_PHOTO = {
  url: 'https://res.cloudinary.com/demo/image/upload/v1/shoppa/messages/a.jpg',
  width: 1280,
  height: 960,
};

describe('Upload routes (HTTP)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const uploadItemImage = vi.fn();
  const uploadMessageImage = vi.fn();

  beforeEach(async () => {
    uploadItemImage.mockReset().mockResolvedValue(ITEM_URL);
    uploadMessageImage.mockReset().mockResolvedValue(MESSAGE_PHOTO);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(createFakePrisma())
      .overrideProvider(CloudinaryService)
      .useValue({ uploadItemImage, uploadMessageImage })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    tokens = moduleRef.get(TokenService);
  });

  afterEach(async () => {
    await app.close();
  });

  const bearer = async (userId: string) =>
    `Bearer ${(await tokens.issue(userId)).accessToken}`;

  const uploadAs = (auth: string, file = 'avatar.png') =>
    request(app.getHttpServer())
      .post('/uploads/item-images')
      .set('Authorization', auth)
      .attach('image', fixture(file));

  it('uploads a PNG and returns its link', async () => {
    const res = await uploadAs(await bearer('user-1')).expect(201);
    expect(res.body).toEqual({ url: ITEM_URL });
    expect(uploadItemImage).toHaveBeenCalledWith(expect.any(Buffer));
  });

  // Refusals that come before the body is read are sent without a file: the
  // server answers early, and a half-sent upload gets its connection reset.
  const withoutFile = (auth?: string) => {
    const req = request(app.getHttpServer())
      .post('/uploads/item-images')
      .field('note', 'no file');
    return auth ? req.set('Authorization', auth) : req;
  };

  it('needs a signed-in user', async () => {
    await withoutFile().expect(401);
    expect(uploadItemImage).not.toHaveBeenCalled();
  });

  it('refuses a GIF with the field message', async () => {
    const res = await uploadAs(
      await bearer('user-1'),
      'not-an-image.gif',
    ).expect(400);
    expect(res.body.fields).toEqual({ image: 'Choose a PNG or JPEG image.' });
    expect(uploadItemImage).not.toHaveBeenCalled();
  });

  it('refuses a request with no file', async () => {
    const res = await withoutFile(await bearer('user-1')).expect(400);
    expect(res.body.message).toEqual(['Choose a photo.']);
  });

  it('cuts off a file over 5 MB with 413', async () => {
    await request(app.getHttpServer())
      .post('/uploads/item-images')
      .set('Authorization', await bearer('user-1'))
      .attach('image', Buffer.alloc(5 * 1024 * 1024 + 1), 'big.png')
      .expect(413);
  });

  it('answers 503 with a plain message when Cloudinary fails', async () => {
    uploadItemImage.mockRejectedValue(
      new ServiceUnavailableException(UPLOAD_FAILED_MESSAGE),
    );
    const res = await uploadAs(await bearer('user-1')).expect(503);
    expect(res.body.message).toBe(UPLOAD_FAILED_MESSAGE);
  });

  it('allows 20 uploads a minute per user, then 429; another user is not held up', async () => {
    const first = await bearer('user-1');
    for (let i = 0; i < 20; i++) await uploadAs(first).expect(201);
    await withoutFile(first).expect(429);
    await uploadAs(await bearer('user-2')).expect(201);
  });

  describe('message photos', () => {
    const sendPhoto = (auth: string, file = 'avatar.png') =>
      request(app.getHttpServer())
        .post('/uploads/message-image')
        .set('Authorization', auth)
        .attach('image', fixture(file));

    it('uploads a photo and returns its link and size', async () => {
      const res = await sendPhoto(await bearer('user-1')).expect(201);
      expect(res.body).toEqual(MESSAGE_PHOTO);
      expect(uploadMessageImage).toHaveBeenCalledWith(expect.any(Buffer));
    });

    it('needs a signed-in user', async () => {
      await request(app.getHttpServer())
        .post('/uploads/message-image')
        .field('note', 'no file')
        .expect(401);
      expect(uploadMessageImage).not.toHaveBeenCalled();
    });

    it('refuses a GIF with the field message', async () => {
      const res = await sendPhoto(
        await bearer('user-1'),
        'not-an-image.gif',
      ).expect(400);
      expect(res.body.fields).toEqual({ image: 'Choose a PNG or JPEG image.' });
      expect(uploadMessageImage).not.toHaveBeenCalled();
    });

    it('shares the 20-a-minute limit with item photos', async () => {
      const auth = await bearer('user-1');
      for (let i = 0; i < 10; i++) await uploadAs(auth).expect(201);
      for (let i = 0; i < 10; i++) await sendPhoto(auth).expect(201);
      await request(app.getHttpServer())
        .post('/uploads/message-image')
        .set('Authorization', auth)
        .field('note', 'no file')
        .expect(429);
      await withoutFile(auth).expect(429);
    });
  });
});
