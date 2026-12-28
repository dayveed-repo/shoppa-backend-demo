import { randomUUID } from 'node:crypto';
import {
  BODY_TOO_LONG,
  EMPTY_MESSAGE,
  messagePagingQuerySchema,
  PHOTO_AGAIN,
  SEND_AGAIN,
  sendMessageSchema,
  TOO_MANY_PHOTOS,
} from './messages.schemas.js';

const clientId = randomUUID();
const photo = {
  url: 'https://res.cloudinary.com/demo/image/upload/shoppa/messages/a.jpg',
  width: 1280,
  height: 960,
};

const problems = (body: unknown) => {
  const result = sendMessageSchema.safeParse(body);
  return result.success
    ? []
    : result.error.issues.map((i) => [i.path.join('.'), i.message]);
};

describe('sendMessageSchema', () => {
  it('trims the text and defaults to no photos', () => {
    expect(
      sendMessageSchema.parse({ clientId, body: '  Is this the brand? ' }),
    ).toEqual({ clientId, body: 'Is this the brand?', images: [] });
  });

  it('accepts a photo with no text', () => {
    expect(sendMessageSchema.parse({ clientId, images: [photo] })).toEqual({
      clientId,
      body: undefined,
      images: [photo],
    });
  });

  it('needs text or a photo; spaces alone are no text', () => {
    expect(problems({ clientId })).toEqual([['body', EMPTY_MESSAGE]]);
    expect(problems({ clientId, body: '   ', images: [] })).toEqual([
      ['body', EMPTY_MESSAGE],
    ]);
  });

  it('allows 1,000 characters, not 1,001', () => {
    expect(problems({ clientId, body: 'a'.repeat(1000) })).toEqual([]);
    expect(problems({ clientId, body: 'a'.repeat(1001) })).toEqual([
      ['body', BODY_TOO_LONG],
    ]);
    expect(BODY_TOO_LONG).toBe('Your message can be at most 1,000 characters.');
  });

  it('allows 4 photos, not 5', () => {
    expect(problems({ clientId, images: Array(4).fill(photo) })).toEqual([]);
    expect(problems({ clientId, images: Array(5).fill(photo) })).toEqual([
      ['images', TOO_MANY_PHOTOS],
    ]);
  });

  it('asks for the photo again when its link or size is broken', () => {
    expect(problems({ clientId, images: [{ ...photo, width: 0 }] })).toEqual([
      ['images.0.width', PHOTO_AGAIN],
    ]);
    expect(problems({ clientId, images: [{ width: 10, height: 10 }] })).toEqual(
      [['images.0.url', PHOTO_AGAIN]],
    );
  });

  it("needs the app's send id", () => {
    expect(problems({ body: 'Hi' })).toEqual([['clientId', SEND_AGAIN]]);
    expect(problems({ clientId: 'abc', body: 'Hi' })).toEqual([
      ['clientId', SEND_AGAIN],
    ]);
  });
});

describe('messagePagingQuerySchema', () => {
  it('gives 30 a page by default, 50 at most', () => {
    expect(messagePagingQuerySchema.parse({})).toEqual({ page: 1, limit: 30 });
    expect(messagePagingQuerySchema.safeParse({ limit: '51' }).success).toBe(
      false,
    );
  });
});
