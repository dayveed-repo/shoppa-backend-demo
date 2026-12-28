import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cloudinary from 'cloudinary';

/** Folder and size for profile photos (prompts/01-auth.md). */
export const AVATAR_FOLDER = 'shoppa/avatars';
export const AVATAR_SIZE = 512;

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
    return new Promise((resolve, reject) => {
      const stream = cloudinary.v2.uploader.upload_stream(
        {
          ...this.credentials,
          secure: true,
          folder: AVATAR_FOLDER,
          resource_type: 'image',
          allowed_formats: ['png', 'jpg', 'jpeg'],
          transformation: [
            {
              width: AVATAR_SIZE,
              height: AVATAR_SIZE,
              crop: 'fill',
              gravity: 'face',
            },
          ],
        },
        (error, result) => {
          if (error || !result?.secure_url) {
            // The message only: Cloudinary errors can echo request details.
            this.logger.error(
              `Avatar upload failed: ${error?.message ?? 'no URL returned'}`,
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
