import type { ParseFilePipe } from '@nestjs/common';
import {
  createImageFilePipe,
  IMAGE_MAX_BYTES,
  IMAGE_TYPE_MESSAGE,
  IMAGE_UPLOAD_OPTIONS,
} from './image-file.pipe.js';

export type { UploadedImage } from './image-file.pipe.js';

/** 5 MB (prompts/01-auth.md). */
export const AVATAR_MAX_BYTES = IMAGE_MAX_BYTES;
export const AVATAR_TYPE_MESSAGE = IMAGE_TYPE_MESSAGE;
export const AVATAR_SIZE_MESSAGE = 'Your photo must be 5 MB or smaller.';

/** Multer limits for the `avatar` field. */
export const AVATAR_UPLOAD_OPTIONS = IMAGE_UPLOAD_OPTIONS;

/** The optional profile photo: no file passes through as `undefined`. */
export function createAvatarFilePipe(): ParseFilePipe {
  return createImageFilePipe({
    field: 'avatar',
    required: false,
    sizeMessage: AVATAR_SIZE_MESSAGE,
  });
}
