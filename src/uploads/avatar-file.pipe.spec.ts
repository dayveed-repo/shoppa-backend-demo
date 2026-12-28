import { BadRequestException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import {
  AVATAR_MAX_BYTES,
  AVATAR_SIZE_MESSAGE,
  AVATAR_TYPE_MESSAGE,
  createAvatarFilePipe,
  type UploadedImage,
} from './avatar-file.pipe.js';

const fixture = (name: string) =>
  readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url));

/** The shape multer hands over, with whatever name and type the phone claims. */
const upload = (buffer: Buffer, mimetype: string, originalname: string) =>
  ({
    buffer,
    mimetype,
    originalname,
    size: buffer.length,
  }) as UploadedImage;

/** The 400 body: the message, and the same message under `avatar`. */
async function refusedWith(result: Promise<unknown>, message: string) {
  const error = await result.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as BadRequestException).getResponse()).toEqual({
    statusCode: 400,
    error: 'Bad Request',
    message: [message],
    fields: { avatar: message },
  });
}

describe('avatar file pipe', () => {
  const pipe = createAvatarFilePipe();

  it('lets no file through (the photo is optional)', async () => {
    await expect(pipe.transform(undefined)).resolves.toBeUndefined();
  });

  it('accepts a PNG', async () => {
    const file = upload(fixture('avatar.png'), 'image/png', 'me.png');
    await expect(pipe.transform(file)).resolves.toBe(file);
  });

  it('accepts a JPEG', async () => {
    const file = upload(fixture('avatar.jpg'), 'image/jpeg', 'me.jpeg');
    await expect(pipe.transform(file)).resolves.toBe(file);
  });

  it('refuses a GIF', async () => {
    const file = upload(fixture('not-an-image.gif'), 'image/gif', 'me.gif');
    await refusedWith(pipe.transform(file), AVATAR_TYPE_MESSAGE);
  });

  it('goes by the contents: a GIF named .png and claiming image/png is refused', async () => {
    const file = upload(fixture('not-an-image.gif'), 'image/png', 'me.png');
    await refusedWith(pipe.transform(file), AVATAR_TYPE_MESSAGE);
  });

  it('refuses a file over 5 MB', async () => {
    const png = fixture('avatar.png');
    const big = Buffer.concat([png, Buffer.alloc(AVATAR_MAX_BYTES)]);
    await refusedWith(
      pipe.transform(upload(big, 'image/png', 'big.png')),
      AVATAR_SIZE_MESSAGE,
    );
  });
});
