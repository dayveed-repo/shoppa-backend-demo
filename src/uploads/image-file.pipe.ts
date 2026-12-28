import {
  BadRequestException,
  FileTypeValidator,
  MaxFileSizeValidator,
  ParseFilePipe,
} from '@nestjs/common';
// Brings in multer's types (the `Express.Multer.File` that FileInterceptor hands over).
import type {} from 'multer';

/** An uploaded file as FileInterceptor hands it over (in memory). */
export type UploadedImage = Express.Multer.File;

/** 5 MB for every photo (profile, items and chat). */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export const IMAGE_TYPE_MESSAGE = 'Choose a PNG or JPEG image.';

/**
 * Multer limits for one image field. A larger upload is cut off while
 * streaming and answered with 413, before it fills memory.
 */
export const IMAGE_UPLOAD_OPTIONS = {
  limits: { fileSize: IMAGE_MAX_BYTES, files: 1 },
};

export const AVATAR_SIZE_MESSAGE = 'Your photo must be 5 MB or smaller.';
export const ITEM_IMAGE_SIZE_MESSAGE = 'Item photos must be 5 MB or smaller.';
export const MESSAGE_IMAGE_SIZE_MESSAGE = 'Photos must be 5 MB or smaller.';
export const PHOTO_MISSING_MESSAGE = 'Choose a photo.';

interface ImageFilePipeOptions {
  /** Form field name, used as the key in the 400's `fields`. */
  field: string;
  required: boolean;
  sizeMessage: string;
  /** Shown when a required file is missing. */
  missingMessage?: string;
}

/**
 * Checks an uploaded photo: PNG or JPEG by its contents (magic numbers), not
 * its name or the type the phone claims, and 5 MB at most. Failures are 400s
 * in the same shape as other validation errors (`message` and `fields`).
 */
export function createImageFilePipe({
  field,
  required,
  sizeMessage,
  missingMessage = PHOTO_MISSING_MESSAGE,
}: ImageFilePipeOptions): ParseFilePipe {
  return new ParseFilePipe({
    fileIsRequired: required,
    exceptionFactory: (error: string) => {
      const message = error === 'File is required' ? missingMessage : error;
      return new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: [message],
        fields: { [field]: message },
      });
    },
    validators: [
      new MaxFileSizeValidator({
        maxSize: IMAGE_MAX_BYTES,
        message: sizeMessage,
      }),
      new FileTypeValidator({
        fileType: /^image\/(png|jpeg)$/,
        errorMessage: IMAGE_TYPE_MESSAGE,
      }),
    ],
  });
}

/**
 * The `avatar` field of sign-up (prompts/01-auth.md): optional, so no file
 * passes through as `undefined`.
 */
export function createAvatarFilePipe(): ParseFilePipe {
  return createImageFilePipe({
    field: 'avatar',
    required: false,
    sizeMessage: AVATAR_SIZE_MESSAGE,
  });
}

/** The `image` field of POST /uploads/item-images (prompts/02-create-post.md). */
export function createItemImagePipe(): ParseFilePipe {
  return createImageFilePipe({
    field: 'image',
    required: true,
    sizeMessage: ITEM_IMAGE_SIZE_MESSAGE,
  });
}

/** The `image` field of POST /uploads/message-image (prompts/05-messaging.md). */
export function createMessageImagePipe(): ParseFilePipe {
  return createImageFilePipe({
    field: 'image',
    required: true,
    sizeMessage: MESSAGE_IMAGE_SIZE_MESSAGE,
  });
}
