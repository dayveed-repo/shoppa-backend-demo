import { BadRequestException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import type { UploadedImage } from './image-file.pipe.js';
import {
  createItemImagePipe,
  ITEM_IMAGE_SIZE_MESSAGE,
} from './item-image.pipe.js';

const fixture = (name: string) =>
  readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url));

const upload = (buffer: Buffer, mimetype: string) =>
  ({
    buffer,
    mimetype,
    originalname: 'x',
    size: buffer.length,
  }) as UploadedImage;

async function refusedWith(result: Promise<unknown>, message: string) {
  const error = await result.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as BadRequestException).getResponse()).toMatchObject({
    message: [message],
    fields: { image: message },
  });
}

describe('item image pipe', () => {
  const pipe = createItemImagePipe();

  it('needs a file', async () => {
    await refusedWith(pipe.transform(undefined), 'Choose a photo.');
  });

  it('accepts a PNG and a JPEG', async () => {
    const png = upload(fixture('avatar.png'), 'image/png');
    const jpg = upload(fixture('avatar.jpg'), 'image/jpeg');
    await expect(pipe.transform(png)).resolves.toBe(png);
    await expect(pipe.transform(jpg)).resolves.toBe(jpg);
  });

  it('goes by the contents: a GIF claiming image/png is refused', async () => {
    await refusedWith(
      pipe.transform(upload(fixture('not-an-image.gif'), 'image/png')),
      'Choose a PNG or JPEG image.',
    );
  });

  it('refuses a file over 5 MB', async () => {
    const big = Buffer.concat([
      fixture('avatar.png'),
      Buffer.alloc(5 * 1024 * 1024),
    ]);
    await refusedWith(
      pipe.transform(upload(big, 'image/png')),
      ITEM_IMAGE_SIZE_MESSAGE,
    );
  });
});
