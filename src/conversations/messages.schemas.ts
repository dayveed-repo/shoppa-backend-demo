import { z } from 'zod';
import { LIST_LIMITS } from '../common/paging.js';

/** Limits from prompts/05-messaging.md. */
export const MESSAGE_LIMITS = {
  bodyMax: 1000,
  imagesMax: 4,
  pageDefault: 30,
} as const;

export const EMPTY_MESSAGE = 'Write a message or add a photo.';
export const BODY_TOO_LONG = `Your message can be at most ${MESSAGE_LIMITS.bodyMax.toLocaleString('en-NG')} characters.`;
export const TOO_MANY_PHOTOS = `Add up to ${MESSAGE_LIMITS.imagesMax} photos.`;
/** A photo link that isn't from our own chat folder, or a size that makes no sense. */
export const PHOTO_AGAIN = 'Upload the photo again.';
/** The app makes `clientId`; a bad one means the send itself went wrong. */
export const SEND_AGAIN = 'Send the message again.';

const wholeNumber = (message: string) =>
  z.coerce.number({ error: message }).int(message);

/** `?page=&limit=` for messages: 30 a page by default, 50 at most. */
export const messagePagingQuerySchema = z.object({
  page: wholeNumber('Page must be a whole number.')
    .min(1, 'Page must be 1 or more.')
    .default(1),
  limit: wholeNumber('Limit must be a whole number.')
    .min(1, 'Limit must be 1 or more.')
    .max(LIST_LIMITS.maxLimit, `Limit can be at most ${LIST_LIMITS.maxLimit}.`)
    .default(MESSAGE_LIMITS.pageDefault),
});

const pixels = z
  .number({ error: PHOTO_AGAIN })
  .int(PHOTO_AGAIN)
  .min(1, PHOTO_AGAIN)
  .max(10_000, PHOTO_AGAIN);

/** A photo as POST /uploads/message-image returned it. */
const messageImageSchema = z.object(
  {
    url: z.string({ error: PHOTO_AGAIN }).trim().min(1, PHOTO_AGAIN),
    width: pixels,
    height: pixels,
  },
  { error: PHOTO_AGAIN },
);

/**
 * JSON body of POST /me/conversations/:id/messages. Text is trimmed and
 * optional when there's a photo; a message needs at least one of the two.
 */
export const sendMessageSchema = z
  .object({
    clientId: z.uuid({ error: SEND_AGAIN }),
    body: z
      .string({ error: EMPTY_MESSAGE })
      .trim()
      .max(MESSAGE_LIMITS.bodyMax, BODY_TOO_LONG)
      .optional()
      .transform((body) => (body ? body : undefined)),
    images: z
      .array(messageImageSchema, { error: PHOTO_AGAIN })
      .max(MESSAGE_LIMITS.imagesMax, TOO_MANY_PHOTOS)
      .default([]),
  })
  .superRefine((message, ctx) => {
    if (!message.body && message.images.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['body'], message: EMPTY_MESSAGE });
    }
  });

export type SendMessageBody = z.infer<typeof sendMessageSchema>;
