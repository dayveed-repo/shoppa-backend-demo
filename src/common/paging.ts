import { z } from 'zod';

/** Page-number paging for every list (AGENTS.md "Paging"). */
export const LIST_LIMITS = { defaultLimit: 20, maxLimit: 50 } as const;

const wholeNumber = (message: string) =>
  z.coerce.number({ error: message }).int(message);

/** `?page=&limit=`: page from 1, limit 1 to 50, 20 by default. */
export const pagingQuerySchema = z.object({
  page: wholeNumber('Page must be a whole number.')
    .min(1, 'Page must be 1 or more.')
    .default(1),
  limit: wholeNumber('Limit must be a whole number.')
    .min(1, 'Limit must be 1 or more.')
    .max(LIST_LIMITS.maxLimit, `Limit can be at most ${LIST_LIMITS.maxLimit}.`)
    .default(LIST_LIMITS.defaultLimit),
});

export type PagingQuery = z.infer<typeof pagingQuerySchema>;

/** The paging details every list response carries next to its items. */
export interface PageInfo {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function pageInfo(
  { page, limit }: PagingQuery,
  total: number,
): PageInfo {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

/** Rows to skip to reach `page`. */
export const skipFor = ({ page, limit }: PagingQuery) => (page - 1) * limit;
