# 03. My posts: list and details

Status: done
Branch: feature/my-posts
Date: 2026-12-28

## Goal

A signed-in buyer can page through their own posts (all, open or completed, newest first) and open any one of them in full, ready for the app's My posts list and post details screens.

## Context

- Builds on `02-create-post.md`: `Post`, `PostItem`, `PostInstalment`, `PostResponse` and `toPostResponse` in `src/posts/`, the `(buyerId, createdAt)` index, the shared Zod pipe, the Prisma error filter and the per-user rate limit.
- Mobile plan: `livelabs-mobile-demo/prompts/04-my-posts.md`.
- Approved mockup (option A list, option C details): https://claude.ai/artifact/L2bNtAhj3QLXmKee8U7yLr
- Skills: `nestjs-feature`.

## Decisions

User's answers (2026-12-28):

- **Completed status:** add `COMPLETED` to `PostStatus` now (migration written, not applied). Nothing sets it yet; a later feature will.
- **Paging:** page numbers, 20 a page (`?page=2`), newest first.
- **List rows:** category, budget, currency, payment type, delivery address, status, date and number of items, plus `total` for the filter. No item photo in the list. Items, note and instalments come only from the details route.
- **Routes:** the buyer's own posts live under `/me/posts`. `GET /posts` and `GET /posts/:id` stay free for the shopper view later, which will get its own fields (for example the area instead of the full address).
- **Tests:** unit tests only; no end-to-end test for this feature.

Defaults:

- `GET /me/posts/:id` answers 404 "Post not found." for a post that doesn't exist, isn't the buyer's, or has an id that isn't a UUID (never 400 or 403, so nothing reveals which ids exist).
- `limit` 1 to 50, default 20. A page past the end returns an empty `posts` list with the real `total`.
- Order: `createdAt` newest first, then `id`, so posts made in the same millisecond keep a stable order between pages.
- `total` and the page are read in one transaction so they agree.
- Rate limit: the general 60 requests a minute per user (no extra limit).
- No new index: the existing `(buyerId, createdAt)` index serves the list; a `(buyerId, status, createdAt)` index can be added if filtering grows slow.

## Scope

- In: `COMPLETED` status, `GET /me/posts`, `GET /me/posts/:id`, unit and HTTP tests, AGENTS.md rules.
- Out (for later): offers (details have no offers field yet), marking a post completed, the shopper-facing `GET /posts` and `GET /posts/:id`, editing or deleting a post.

## API and data

**Migration** `prisma/migrations/<timestamp>_add_completed_post_status/migration.sql`: `ALTER TYPE "post_status" ADD VALUE 'COMPLETED';` Written from the schema diff with no database, replayed on `THROW_AWAY_DB` then cleaned up, not applied to `DATABASE_URL`.

**`GET /me/posts`** (signed in)
- Query: `status` (`OPEN` | `COMPLETED`, optional; leave out for all), `page` (whole number from 1, default 1), `limit` (1 to 50, default 20). Bad values: 400 with `fields`, e.g. "Choose a status of OPEN or COMPLETED.", "Page must be 1 or more.".
- 200:
  ```json
  {
    "posts": [
      {
        "id": "uuid",
        "category": "Grocery (food stuffs)",
        "budgetAmount": 5000000,
        "currency": "NGN",
        "paymentType": "TWO_INSTALMENTS",
        "deliveryAddress": "National Theatre, Iganmu, Lagos",
        "status": "OPEN",
        "itemCount": 4,
        "createdAt": "2026-12-28T13:24:00.000Z"
      }
    ],
    "page": 1,
    "limit": 20,
    "total": 6,
    "totalPages": 1
  }
  ```
- Only the signed-in buyer's posts, always.

**`GET /me/posts/:id`** (signed in)
- 200: `{ "post": PostResponse }`, the same shape `POST /posts` returns (items and instalments in order).
- 404 "Post not found." as above.

The app picks up: both routes, the `COMPLETED` status, and `itemCount`.

## Steps

Each step is one commit. Stop after each and wait for the user to commit.

1. **Completed status.** Files: `prisma/schema.prisma`, the new migration, `test/e2e-support/throwaway-db.ts` if its enum list needs it. Check: replay every migration on the throwaway database, then drop what the run made. Commit: `feat(db): add completed post status`
2. **List my posts.** Files: `src/posts/my-posts.controller.ts` (`@Controller('me/posts')`), `src/posts/posts.schemas.ts` (`listMyPostsQuerySchema`), `src/posts/post.response.ts` (`PostSummary`, `toPostSummary`), `src/posts/posts.service.ts` (`listMine`), `src/posts/posts.module.ts`, `test/support/fake-prisma.ts` if needed. Tests: query rules, paging maths (`totalPages`, past the end), status filter, only the buyer's posts, order, HTTP 401 and 400. Commit: `feat(posts): list my posts`
3. **Post details.** Files: the same controller and service (`findMine`). Tests: own post in full, someone else's post 404, missing 404, non-UUID 404, signed out 401. Commit: `feat(posts): show one of my posts`
4. **Docs.** Files: `AGENTS.md` (the `/me` rule for a user's own records, paging shape, 404 rule), this plan's Result. Commit: `docs(posts): record my posts rules`

## Tests

- Unit: `posts.schemas.spec.ts` (query defaults and limits), `posts.service.spec.ts` (paging, filter, ownership, order, 404), `my-posts.controller.spec.ts` (HTTP shapes, 400, 401, 404).
- End-to-end: none (user's answer). The existing auth and create-post end-to-end tests must still pass.

## Verification

- `npm run lint`, `npm run format:check`, `npm run test`, `npm run build`: all pass.
- `npm run test:e2e` on the throwaway database: the existing 13 tests pass and the database is empty afterwards.
- Migration replay on the throwaway database: `prisma migrate diff` reports no difference afterwards.

## Result

Closed 2026-12-28 on `feature/my-posts`.

1. **Completed status** (commit `24f6290`): `COMPLETED` added to `PostStatus`; migration `20261228160000_add_completed_post_status` (`ALTER TYPE "post_status" ADD VALUE 'COMPLETED'`), written from the schema diff with no database. Replayed with every migration on the throwaway database through the e2e run; the database was empty before and after. Not applied to `DATABASE_URL`.
2. and 3. **List and details** (one commit, `1b52f0c`, because both change the same service, controller and tests): `MyPostsController` (`/me/posts`), `PostsService.listMine` and `findMine`, `listMyPostsQuerySchema`, `PostSummary`/`toPostSummary`/`PostPage`. The fake Prisma gained `count`, `findMany` (order, skip, take, `_count`), `findFirst` and array `$transaction`.
4. **Docs**: `AGENTS.md` rules for `/me` routes, page-number paging, the same-404 rule, the two statuses and the routes; this Result.

As planned, with these details settled while building:

- Bad query values answer 400 with a message per field: "Choose a status of OPEN or COMPLETED.", "Page must be 1 or more.", "Page must be a whole number.", "Limit must be 1 or more.", "Limit can be at most 50.".
- A buyer with no posts gets `totalPages: 0`.

Checks at close: 204 unit tests pass (21 new in `my-posts.service.spec.ts` and `my-posts.controller.spec.ts`); the 13 end-to-end tests pass on the throwaway database; lint, Prettier and the build pass.

Left for later: offers on the details, marking a post completed, the shopper view under `/posts`, editing or deleting posts, and a `(buyerId, status, createdAt)` index if filtered lists grow slow.
