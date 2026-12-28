import { pageInfo, pagingQuerySchema, skipFor } from './paging.js';

describe('paging', () => {
  it('defaults to page 1 of 20', () => {
    expect(pagingQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
  });

  it('reads numbers from the query string', () => {
    expect(pagingQuerySchema.parse({ page: '3', limit: '5' })).toEqual({
      page: 3,
      limit: 5,
    });
  });

  it('refuses a page below 1 and a limit above 50', () => {
    const result = pagingQuerySchema.safeParse({ page: '0', limit: '51' });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message)).toEqual([
      'Page must be 1 or more.',
      'Limit can be at most 50.',
    ]);
  });

  it('works out the skip and the page count', () => {
    expect(skipFor({ page: 3, limit: 20 })).toBe(40);
    expect(pageInfo({ page: 2, limit: 20 }, 45)).toEqual({
      page: 2,
      limit: 20,
      total: 45,
      totalPages: 3,
    });
    expect(pageInfo({ page: 1, limit: 20 }, 0).totalPages).toBe(0);
  });
});
