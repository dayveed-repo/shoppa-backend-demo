import {
  FileTypeValidator,
  MaxFileSizeValidator,
  ParseFilePipe,
} from '@nestjs/common';
// Brings in multer's types (the `Express.Multer.File` that FileInterceptor hands over).
import type {} from 'multer';

/** An uploaded file as FileInterceptor hands it over (in memory). */
export type UploadedImage = Express.Multer.File;

/** 5 MB (prompts/01-auth.md). */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

export const AVATAR_TYPE_MESSAGE = 'Choose a PNG or JPEG image.';
export const AVATAR_SIZE_MESSAGE = 'Your photo must be 5 MB or smaller.';

/**
 * Multer limits for the `avatar` field. A larger upload is cut off while
 * streaming and answered with 413, before it fills memory.
 */
export const AVATAR_UPLOAD_OPTIONS = {
  limits: { fileSize: AVATAR_MAX_BYTES, files: 1 },
};

/**
 * Checks an optional profile photo: PNG or JPEG by its contents (magic
 * numbers), not its name or the type the phone claims, and 5 MB at most.
 * No file passes through as `undefined`.
 */
export function createAvatarFilePipe(): ParseFilePipe {
  return new ParseFilePipe({
    fileIsRequired: false,
    validators: [
      new MaxFileSizeValidator({
        maxSize: AVATAR_MAX_BYTES,
        message: AVATAR_SIZE_MESSAGE,
      }),
      new FileTypeValidator({
        fileType: /^image\/(png|jpeg)$/,
        errorMessage: AVATAR_TYPE_MESSAGE,
      }),
    ],
  });
}
