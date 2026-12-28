import { z } from 'zod';
import { PaymentType, PostStatus } from '../generated/prisma/enums.js';
import { BUDGET_LIMITS } from './money.js';

/** Limits from prompts/02-create-post.md. */
export const POST_LIMITS = {
  categoryMax: 60,
  noteMax: 250,
  addressMax: 200,
  itemsMin: 1,
  itemsMax: 50,
  itemNameMax: 80,
} as const;

const formatNaira = (n: number) => `₦${n.toLocaleString('en-NG')}`;

const requiredText = (empty: string, max: number, tooLong: string) =>
  z.string({ error: empty }).trim().min(1, empty).max(max, tooLong);

/**
 * Shape of an item photo link: https, Cloudinary, our `shoppa/items` folder.
 * The service also checks the cloud name is ours (it comes from config).
 */
export const ITEM_IMAGE_URL =
  /^https:\/\/res\.cloudinary\.com\/[^/\s]+\/image\/upload\/(?:[^?#\s]+\/)?shoppa\/items\/[^/?#\s]+$/;

export const ITEM_IMAGE_MESSAGE = 'Add the photo again.';

export const postItemSchema = z.object({
  name: requiredText(
    'Enter the item name.',
    POST_LIMITS.itemNameMax,
    `Item names can be at most ${POST_LIMITS.itemNameMax} characters.`,
  ),
  imageUrl: z
    .string({ error: ITEM_IMAGE_MESSAGE })
    .trim()
    .regex(ITEM_IMAGE_URL, ITEM_IMAGE_MESSAGE)
    .optional(),
});

/** JSON body of POST /posts. Text is trimmed; the budget is whole naira. */
export const createPostSchema = z.object({
  category: requiredText(
    'Choose a category.',
    POST_LIMITS.categoryMax,
    `The category can be at most ${POST_LIMITS.categoryMax} characters.`,
  ),
  note: requiredText(
    'Add a note.',
    POST_LIMITS.noteMax,
    `Keep the note to ${POST_LIMITS.noteMax} characters.`,
  ),
  budget: z
    .number({ error: 'Enter your budget.' })
    .int('Enter your budget in whole naira.')
    .min(
      BUDGET_LIMITS.min,
      `Enter a budget of at least ${formatNaira(BUDGET_LIMITS.min)}.`,
    )
    .max(
      BUDGET_LIMITS.max,
      `Your budget can be at most ${formatNaira(BUDGET_LIMITS.max)}.`,
    ),
  paymentType: z.enum(PaymentType, { error: 'Choose how you want to pay.' }),
  deliveryAddress: requiredText(
    'Choose a delivery address.',
    POST_LIMITS.addressMax,
    `The address can be at most ${POST_LIMITS.addressMax} characters.`,
  ),
  items: z
    .array(postItemSchema, { error: 'Add at least one item.' })
    .min(POST_LIMITS.itemsMin, 'Add at least one item.')
    .max(
      POST_LIMITS.itemsMax,
      `A list can have at most ${POST_LIMITS.itemsMax} items.`,
    ),
});

export type CreatePostBody = z.infer<typeof createPostSchema>;

/** Paging limits for GET /me/posts (prompts/03-my-posts.md). */
export const LIST_LIMITS = { defaultLimit: 20, maxLimit: 50 } as const;

const wholeNumber = (message: string) =>
  z.coerce.number({ error: message }).int(message);

/** Query of GET /me/posts. `status` left out means every status. */
export const listMyPostsQuerySchema = z.object({
  status: z
    .enum(Object.values(PostStatus) as [PostStatus, ...PostStatus[]], {
      error: `Choose a status of ${Object.values(PostStatus).join(' or ')}.`,
    })
    .optional(),
  page: wholeNumber('Page must be a whole number.')
    .min(1, 'Page must be 1 or more.')
    .default(1),
  limit: wholeNumber('Limit must be a whole number.')
    .min(1, 'Limit must be 1 or more.')
    .max(LIST_LIMITS.maxLimit, `Limit can be at most ${LIST_LIMITS.maxLimit}.`)
    .default(LIST_LIMITS.defaultLimit),
});

export type ListMyPostsQuery = z.infer<typeof listMyPostsQuerySchema>;
