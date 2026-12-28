import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cloudinary from 'cloudinary';
import {
  CloudinaryService,
  UPLOAD_FAILED_MESSAGE,
  parseCloudinaryUrl,
} from './cloudinary.service.js';

vi.mock('cloudinary', () => ({
  default: { v2: { uploader: { upload_stream: vi.fn() } } },
}));

type Callback = (
  error?: { message: string },
  result?: { secure_url?: string },
) => void;

const uploadStream = vi.mocked(cloudinary.v2.uploader.upload_stream);
const service = new CloudinaryService(
  new ConfigService({
    CLOUDINARY_URL: 'cloudinary://key123:s%40cret@demo-cloud',
  }),
);

/** Makes the mocked upload answer with `error` or `result` once the bytes are sent. */
function cloudinaryAnswers(error?: { message: string }, result?: object) {
  const end = vi.fn();
  uploadStream.mockImplementation(((_: unknown, callback: Callback) => {
    end.mockImplementation(() => callback(error, result));
    return { end };
  }) as never);
  return end;
}

describe('parseCloudinaryUrl', () => {
  it('splits key, secret and cloud name', () => {
    expect(
      parseCloudinaryUrl('cloudinary://key123:s%40cret@demo-cloud'),
    ).toEqual({
      cloud_name: 'demo-cloud',
      api_key: 'key123',
      api_secret: 's@cret',
    });
  });
});

describe('CloudinaryService.uploadAvatar', () => {
  beforeEach(() => uploadStream.mockReset());

  it('sends the bytes to the avatars folder, 512 × 512 around the face, and returns the https URL', async () => {
    const end = cloudinaryAnswers(undefined, {
      secure_url: 'https://res.cloudinary.com/demo-cloud/a.png',
    });
    const bytes = Buffer.from('image');

    await expect(service.uploadAvatar(bytes)).resolves.toBe(
      'https://res.cloudinary.com/demo-cloud/a.png',
    );
    expect(end).toHaveBeenCalledWith(bytes);
    expect(uploadStream.mock.calls[0][0]).toMatchObject({
      cloud_name: 'demo-cloud',
      api_key: 'key123',
      api_secret: 's@cret',
      folder: 'shoppa/avatars',
      allowed_formats: ['png', 'jpg', 'jpeg'],
      transformation: [
        { width: 512, height: 512, crop: 'fill', gravity: 'face' },
      ],
    });
  });

  it('answers 503 with a plain message when Cloudinary fails', async () => {
    cloudinaryAnswers({ message: 'Invalid api_key' });
    await expect(service.uploadAvatar(Buffer.from('x'))).rejects.toThrow(
      new ServiceUnavailableException(UPLOAD_FAILED_MESSAGE),
    );
  });

  it('answers 503 when no URL comes back', async () => {
    cloudinaryAnswers(undefined, {});
    await expect(service.uploadAvatar(Buffer.from('x'))).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

describe('CloudinaryService.uploadItemImage', () => {
  beforeEach(() => uploadStream.mockReset());

  it('sends the bytes to the items folder at 512 × 512 and returns the https URL', async () => {
    const url =
      'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/items/a.jpg';
    const end = cloudinaryAnswers(undefined, { secure_url: url });
    const bytes = Buffer.from('item');

    await expect(service.uploadItemImage(bytes)).resolves.toBe(url);
    expect(end).toHaveBeenCalledWith(bytes);
    expect(uploadStream.mock.calls[0][0]).toMatchObject({
      folder: 'shoppa/items',
      allowed_formats: ['png', 'jpg', 'jpeg'],
      transformation: [
        { width: 512, height: 512, crop: 'fill', gravity: 'auto' },
      ],
    });
  });

  it('answers 503 with the same plain message when Cloudinary fails', async () => {
    cloudinaryAnswers({ message: 'Invalid api_key' });
    await expect(service.uploadItemImage(Buffer.from('x'))).rejects.toThrow(
      new ServiceUnavailableException(UPLOAD_FAILED_MESSAGE),
    );
  });
});

describe('CloudinaryService.isOwnItemImage', () => {
  it.each([
    'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/items/a.jpg',
    'https://res.cloudinary.com/demo-cloud/image/upload/shoppa/items/a.png',
  ])('accepts our item photo %s', (url) => {
    expect(service.isOwnItemImage(url)).toBe(true);
  });

  it.each([
    'https://res.cloudinary.com/other-cloud/image/upload/v1/shoppa/items/a.jpg',
    'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/avatars/a.jpg',
    'https://res.cloudinary.com/demo-cloud-x/image/upload/shoppa/items/a.jpg',
    'https://example.com/shoppa/items/a.jpg',
  ])('refuses %s', (url) => {
    expect(service.isOwnItemImage(url)).toBe(false);
  });
});

describe('CloudinaryService.uploadMessageImage', () => {
  beforeEach(() => uploadStream.mockReset());

  it('shrinks the photo to fit 1280 px in the messages folder, uncropped, and returns its link and size', async () => {
    const url =
      'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/messages/a.jpg';
    const end = cloudinaryAnswers(undefined, {
      secure_url: url,
      width: 1280,
      height: 960,
    });
    const bytes = Buffer.from('chat');

    await expect(service.uploadMessageImage(bytes)).resolves.toEqual({
      url,
      width: 1280,
      height: 960,
    });
    expect(end).toHaveBeenCalledWith(bytes);
    expect(uploadStream.mock.calls[0][0]).toMatchObject({
      folder: 'shoppa/messages',
      allowed_formats: ['png', 'jpg', 'jpeg'],
      transformation: [{ width: 1280, height: 1280, crop: 'limit' }],
    });
  });

  it('answers 503 with the same plain message when Cloudinary fails', async () => {
    cloudinaryAnswers({ message: 'Invalid api_key' });
    await expect(service.uploadMessageImage(Buffer.from('x'))).rejects.toThrow(
      new ServiceUnavailableException(UPLOAD_FAILED_MESSAGE),
    );
  });
});

describe('CloudinaryService.isOwnMessageImage', () => {
  it('accepts our chat photo', () => {
    expect(
      service.isOwnMessageImage(
        'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/messages/a.jpg',
      ),
    ).toBe(true);
  });

  it.each([
    'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/items/a.jpg',
    'https://res.cloudinary.com/other-cloud/image/upload/v1/shoppa/messages/a.jpg',
    'https://example.com/shoppa/messages/a.jpg',
  ])('refuses %s', (url) => {
    expect(service.isOwnMessageImage(url)).toBe(false);
  });
});
