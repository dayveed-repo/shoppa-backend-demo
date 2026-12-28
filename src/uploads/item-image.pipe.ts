import type { ParseFilePipe } from '@nestjs/common';
import { createImageFilePipe } from './image-file.pipe.js';

export const ITEM_IMAGE_SIZE_MESSAGE = 'Item photos must be 5 MB or smaller.';

/** The `image` field of POST /uploads/item-images: required, PNG/JPEG, 5 MB. */
export function createItemImagePipe(): ParseFilePipe {
  return createImageFilePipe({
    field: 'image',
    required: true,
    sizeMessage: ITEM_IMAGE_SIZE_MESSAGE,
    missingMessage: 'Choose a photo.',
  });
}
