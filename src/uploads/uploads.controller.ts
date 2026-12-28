import {
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { CloudinaryService, type StoredImage } from './cloudinary.service.js';
import {
  createItemImagePipe,
  createMessageImagePipe,
  IMAGE_UPLOAD_OPTIONS,
  type UploadedImage,
} from './image-file.pipe.js';

/**
 * 20 photo uploads a minute per user, shared by item and chat photos
 * (prompts/02-create-post.md, prompts/05-messaging.md). The fixed key makes
 * both routes count against one total instead of one each.
 */
export const PHOTO_UPLOAD_LIMIT = {
  default: {
    limit: 20,
    ttl: 60_000,
    generateKey: (_context: unknown, tracker: string, throttler: string) =>
      `photo-uploads:${throttler}:${tracker}`,
  },
};

export interface UploadedImageResponse {
  url: string;
}

@Controller('uploads')
export class UploadsController {
  constructor(private readonly cloudinary: CloudinaryService) {}

  /**
   * Multipart with one `image` file. The app uploads each item photo as the
   * item is added, then sends the returned `url` with the post.
   */
  @Post('item-images')
  @Throttle(PHOTO_UPLOAD_LIMIT)
  @UseInterceptors(FileInterceptor('image', IMAGE_UPLOAD_OPTIONS))
  async uploadItemImage(
    @UploadedFile(createItemImagePipe()) image: UploadedImage,
  ): Promise<UploadedImageResponse> {
    return { url: await this.cloudinary.uploadItemImage(image.buffer) };
  }

  /**
   * Multipart with one `image` file. The app uploads each chat photo as soon
   * as it's picked, then sends the returned link and size with the message.
   */
  @Post('message-image')
  @Throttle(PHOTO_UPLOAD_LIMIT)
  @UseInterceptors(FileInterceptor('image', IMAGE_UPLOAD_OPTIONS))
  uploadMessageImage(
    @UploadedFile(createMessageImagePipe()) image: UploadedImage,
  ): Promise<StoredImage> {
    return this.cloudinary.uploadMessageImage(image.buffer);
  }
}
