import {
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { CloudinaryService } from './cloudinary.service.js';
import { IMAGE_UPLOAD_OPTIONS, type UploadedImage } from './image-file.pipe.js';
import { createItemImagePipe } from './item-image.pipe.js';

/** 20 item photos a minute per user (prompts/02-create-post.md). */
export const ITEM_IMAGE_LIMIT = { default: { limit: 20, ttl: 60_000 } };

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
  @Throttle(ITEM_IMAGE_LIMIT)
  @UseInterceptors(FileInterceptor('image', IMAGE_UPLOAD_OPTIONS))
  async uploadItemImage(
    @UploadedFile(createItemImagePipe()) image: UploadedImage,
  ): Promise<UploadedImageResponse> {
    return { url: await this.cloudinary.uploadItemImage(image.buffer) };
  }
}
