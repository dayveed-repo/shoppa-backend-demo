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

/** 5 MB for every photo (profile and items). */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export const IMAGE_TYPE_MESSAGE = 'Choose a PNG or JPEG image.';

/**
 * Multer limits for one image field. A larger upload is cut off while
 * streaming and answered with 413, before it fills memory.
 */
export const IMAGE_UPLOAD_OPTIONS = {
  limits: { fileSize: IMAGE_MAX_BYTES, files: 1 },
};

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
  missingMessage = 'Choose a photo.',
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
