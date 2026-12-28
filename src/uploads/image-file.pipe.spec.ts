import { BadRequestException, type ParseFilePipe } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import {
  AVATAR_SIZE_MESSAGE,
  createAvatarFilePipe,
  createItemImagePipe,
  createMessageImagePipe,
  IMAGE_MAX_BYTES,
  IMAGE_TYPE_MESSAGE,
  ITEM_IMAGE_SIZE_MESSAGE,
  MESSAGE_IMAGE_SIZE_MESSAGE,
  PHOTO_MISSING_MESSAGE,
  type UploadedImage,
} from './image-file.pipe.js';

const fixture = (name: string) =>
  readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url));

/** The shape multer hands over, with whatever name and type the phone claims. */
const upload = (buffer: Buffer, mimetype: string, originalname = 'x') =>
  ({
    buffer,
    mimetype,
    originalname,
    size: buffer.length,
  }) as UploadedImage;

/** The 400 body: the message, and the same message under the form field. */
async function refusedWith(
  result: Promise<unknown>,
  field: string,
  message: string,
) {
  const error = await result.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as BadRequestException).getResponse()).toEqual({
    statusCode: 400,
    error: 'Bad Request',
    message: [message],
    fields: { [field]: message },
  });
}

/** Every photo pipe checks type by contents and size the same way. */
describe.each<[string, () => ParseFilePipe, string, string]>([
  ['avatar', createAvatarFilePipe, 'avatar', AVATAR_SIZE_MESSAGE],
  ['item photo', createItemImagePipe, 'image', ITEM_IMAGE_SIZE_MESSAGE],
  ['chat photo', createMessageImagePipe, 'image', MESSAGE_IMAGE_SIZE_MESSAGE],
])('%s pipe', (_name, create, field, sizeMessage) => {
  const pipe = create();

  it('accepts a PNG and a JPEG', async () => {
    const png = upload(fixture('avatar.png'), 'image/png', 'me.png');
    const jpg = upload(fixture('avatar.jpg'), 'image/jpeg', 'me.jpeg');
    await expect(pipe.transform(png)).resolves.toBe(png);
    await expect(pipe.transform(jpg)).resolves.toBe(jpg);
  });

  it('refuses a GIF', async () => {
    const file = upload(fixture('not-an-image.gif'), 'image/gif', 'me.gif');
    await refusedWith(pipe.transform(file), field, IMAGE_TYPE_MESSAGE);
  });

  it('goes by the contents: a GIF named .png and claiming image/png is refused', async () => {
    const file = upload(fixture('not-an-image.gif'), 'image/png', 'me.png');
    await refusedWith(pipe.transform(file), field, IMAGE_TYPE_MESSAGE);
  });

  it('refuses a file over 5 MB', async () => {
    const big = Buffer.concat([
      fixture('avatar.png'),
      Buffer.alloc(IMAGE_MAX_BYTES),
    ]);
    await refusedWith(
      pipe.transform(upload(big, 'image/png', 'big.png')),
      field,
      sizeMessage,
    );
  });
});

describe('missing files', () => {
  it('lets no avatar through (the profile photo is optional)', async () => {
    await expect(
      createAvatarFilePipe().transform(undefined),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['item photo', createItemImagePipe],
    ['chat photo', createMessageImagePipe],
  ])('needs a %s', async (_name, create) => {
    await refusedWith(
      create().transform(undefined),
      'image',
      PHOTO_MISSING_MESSAGE,
    );
  });
});
