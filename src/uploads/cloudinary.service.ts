import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cloudinary from 'cloudinary';

/**
 * Folders and sizes for photos (prompts/01-auth.md, prompts/02-create-post.md,
 * prompts/05-messaging.md).
 */
export const AVATAR_FOLDER = 'shoppa/avatars';
export const ITEM_FOLDER = 'shoppa/items';
export const MESSAGE_FOLDER = 'shoppa/messages';
export const AVATAR_SIZE = 512;
export const ITEM_IMAGE_SIZE = 512;
/** Chat photos keep their shape and are only shrunk to fit this box. */
export const MESSAGE_IMAGE_MAX = 1280;

/** A stored photo: its https link and its size after Cloudinary's resize. */
export interface StoredImage {
  url: string;
  width: number;
  height: number;
}

export const UPLOAD_FAILED_MESSAGE =
  "We couldn't upload your photo. Please try again.";

interface CloudinaryCredentials {
  cloud_name: string;
  api_key: string;
  api_secret: string;
}

/** Splits cloudinary://API_KEY:API_SECRET@CLOUD_NAME into its parts. */
export function parseCloudinaryUrl(url: string): CloudinaryCredentials {
  const parsed = new URL(url);
  return {
    cloud_name: parsed.hostname,
    api_key: decodeURIComponent(parsed.username),
    api_secret: decodeURIComponent(parsed.password),
  };
}

/**
 * Uploads images to Cloudinary. Credentials are passed on each call, never
 * set globally, so nothing else in the process can pick them up by accident.
 */
@Injectable()
export class CloudinaryService {
  private readonly logger = new Logger(CloudinaryService.name);
  private readonly credentials: CloudinaryCredentials;

  constructor(config: ConfigService) {
    this.credentials = parseCloudinaryUrl(
      config.getOrThrow<string>('CLOUDINARY_URL'),
    );
  }

  /**
   * Stores a profile photo, cropped around the face to 512 × 512, and
   * returns its https URL. Throws 503 with a plain message if Cloudinary fails.
   */
  async uploadAvatar(image: Buffer): Promise<string> {
    const stored = await this.upload(image, 'Avatar', AVATAR_FOLDER, {
      width: AVATAR_SIZE,
      height: AVATAR_SIZE,
      crop: 'fill',
      gravity: 'face',
    });
    return stored.url;
  }

  /**
   * Stores a shopping-list item photo, cropped to 512 × 512 around what
   * Cloudinary judges the subject, and returns its https URL. 503 on failure.
   */
  async uploadItemImage(image: Buffer): Promise<string> {
    const stored = await this.upload(image, 'Item photo', ITEM_FOLDER, {
      width: ITEM_IMAGE_SIZE,
      height: ITEM_IMAGE_SIZE,
      crop: 'fill',
      gravity: 'auto',
    });
    return stored.url;
  }

  /**
   * Stores a chat photo, shrunk to fit within 1280 × 1280 without cropping
   * (smaller photos stay as they are), and returns its link and final size,
   * so the app can size the bubble before the picture loads. 503 on failure.
   */
  uploadMessageImage(image: Buffer): Promise<StoredImage> {
    return this.upload(image, 'Message photo', MESSAGE_FOLDER, {
      width: MESSAGE_IMAGE_MAX,
      height: MESSAGE_IMAGE_MAX,
      crop: 'limit',
    });
  }

  /** True when `url` is an item photo in this app's own Cloudinary account. */
  isOwnItemImage(url: string): boolean {
    return this.isOwnImage(url, ITEM_FOLDER);
  }

  /** True when `url` is a chat photo in this app's own Cloudinary account. */
  isOwnMessageImage(url: string): boolean {
    return this.isOwnImage(url, MESSAGE_FOLDER);
  }

  private isOwnImage(url: string, folder: string): boolean {
    const prefix = `https://res.cloudinary.com/${this.credentials.cloud_name}/image/upload/`;
    return url.startsWith(prefix) && url.includes(`/${folder}/`);
  }

  private upload(
    image: Buffer,
    label: string,
    folder: string,
    transformation: Record<string, string | number>,
  ): Promise<StoredImage> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.v2.uploader.upload_stream(
        {
          ...this.credentials,
          secure: true,
          folder,
          resource_type: 'image',
          allowed_formats: ['png', 'jpg', 'jpeg'],
          transformation: [transformation],
        },
        (error, result) => {
          if (error || !result?.secure_url) {
            // The message only: Cloudinary errors can echo request details.
            this.logger.error(
              `${label} upload failed: ${error?.message ?? 'no URL returned'}`,
            );
            reject(new ServiceUnavailableException(UPLOAD_FAILED_MESSAGE));
            return;
          }
          resolve({
            url: result.secure_url,
            width: result.width,
            height: result.height,
          });
        },
      );
      stream.end(image);
    });
  }
}
