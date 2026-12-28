import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cloudinary from 'cloudinary';

/** Folders and size for photos (prompts/01-auth.md, prompts/02-create-post.md). */
export const AVATAR_FOLDER = 'shoppa/avatars';
export const ITEM_FOLDER = 'shoppa/items';
export const AVATAR_SIZE = 512;
export const ITEM_IMAGE_SIZE = 512;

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
  uploadAvatar(image: Buffer): Promise<string> {
    return this.upload(image, 'Avatar', AVATAR_FOLDER, {
      width: AVATAR_SIZE,
      height: AVATAR_SIZE,
      crop: 'fill',
      gravity: 'face',
    });
  }

  /**
   * Stores a shopping-list item photo, cropped to 512 × 512 around what
   * Cloudinary judges the subject, and returns its https URL. 503 on failure.
   */
  uploadItemImage(image: Buffer): Promise<string> {
    return this.upload(image, 'Item photo', ITEM_FOLDER, {
      width: ITEM_IMAGE_SIZE,
      height: ITEM_IMAGE_SIZE,
      crop: 'fill',
      gravity: 'auto',
    });
  }

  /** True when `url` is an item photo in this app's own Cloudinary account. */
  isOwnItemImage(url: string): boolean {
    const prefix = `https://res.cloudinary.com/${this.credentials.cloud_name}/image/upload/`;
    return url.startsWith(prefix) && url.includes(`/${ITEM_FOLDER}/`);
  }

  private upload(
    image: Buffer,
    label: string,
    folder: string,
    transformation: Record<string, string | number>,
  ): Promise<string> {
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
          resolve(result.secure_url);
        },
      );
      stream.end(image);
    });
  }
}
