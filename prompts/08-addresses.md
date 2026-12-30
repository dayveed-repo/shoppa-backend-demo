# 08. My Addresses

Status: done
Branch: feature/my-addresses
Date: 2026-12-30

## Goal

A signed-in user keeps a list of their own delivery addresses: they can list them, add one (typed or from their current location) and remove one. The post flow offers these addresses in place of the 5 fixed places.

## Context

- Posts keep their delivery address as their own text (`Post.deliveryAddress`, 1 to 200 characters, `src/posts/posts.schemas.ts`), so a saved address is never linked to a post.
- Paging uses `src/common/paging.ts` (`pagingQuerySchema`, `pageInfo`, `skipFor`), newest first, as in `GET /me/posts` and a post's offers.
- Signed-in routes under `/me` use the access-token guard (`src/auth/`), as in `src/posts/my-posts.controller.ts`.
- Mobile plan: `livelabs-mobile-demo/prompts/10-addresses.md`. Mockup (no Figma design for these screens): https://claude.ai/artifact/FrFbD4KRN7gDFwvgJ5pEd3
- Skills: `nestjs-feature`.

## Decisions

User's answers (2026-12-30):

1. **What's stored:** the address text only (no label, no coordinates).
2. **Limits:** no limit on how many; the same address twice is refused.
3. **The 5 fixed places:** removed from the app; the backend never had them.
4. **Removing:** deletes the row for good. Posts and orders already made keep their own copy of the address.
5. **From the post flow:** "Add new address" there saves to the list; the current location is used for that post only and is not saved.
6. **Order:** newest first, 20 a page, page numbers.
7. **End-to-end tests:** none; unit and HTTP tests only.

Defaults:

- **Text rules:** trimmed, runs of spaces and line breaks become one space, 5 to 200 characters. "Enter the address." when empty, "The address needs at least 5 characters." and "The address can be at most 200 characters."
- **Repeats:** compared without case and extra spaces through a stored `address_key` (the text lowercased with single spaces), unique per user. A repeat is 409 `{ message, fields: { address } }` "You've already saved this address." (the same `fields` shape as a taken email). Two people may save the same address.
- **Not yours:** removing an address that doesn't exist or belongs to someone else is 404 "Address not found.", so ids of other people's addresses are never confirmed.
- **Rate limits:** the general 60 a minute only.
- **Repeated create:** no `clientId`. A retried request either saves once or gets the 409 repeat, which the app treats as already saved when it was its own retry (mobile plan).

## Scope

- In: the `addresses` table, list, add and remove routes, unit and HTTP tests, AGENTS.md notes.
- Out (for later): a Postman section (user's call, 2026-12-30), labels (Home, Work), coordinates and distance, editing an address, a default address, address search through a paid API.

## API and data

- `GET /me/addresses?page=&limit=` (access token). 200 `{ addresses: [{ id, address, createdAt }], page, limit, total, totalPages }`, newest first. 400 bad paging.
- `POST /me/addresses` (access token) `{ address }`. 201 `{ address: { id, address, createdAt } }`. 400 `{ message, fields: { address } }` text rules; 409 repeat as above.
- `DELETE /me/addresses/:id` (access token). 204. 404 "Address not found." (missing, someone else's, or not a UUID).
- **Schema:** `Address` (`addresses`): `id` UUID, `userId` (`user_id`, cascade on user delete), `address` text, `addressKey` (`address_key`), `createdAt` (`created_at`, timestamptz). `@@unique([userId, addressKey])`, `@@index([userId, createdAt])`. `User.addresses Address[]`.
- **Migration:** `prisma/migrations/20261230180000_add_addresses/`, replayed on `THROW_AWAY_DB` only, not applied to the dev database.
- **Env:** none new.
- **Mobile picks up:** the three routes and the 409 `fields.address`.

## Steps

Each step is one commit. Stop after each and wait for the user to commit.

1. **Table and migration.** Files: `prisma/schema.prisma`, the migration, `prisma generate`. Replay migrations on the throwaway DB and leave it as found. Commit: `feat(addresses): add the addresses table`
2. **Routes.** Files: `src/addresses/addresses.schemas.ts` (text rules, `addressKey()`), `addresses.service.ts` (list, add with the repeat as 409 from P2002, remove scoped to the user), `addresses.controller.ts` (`/me/addresses`), `address.response.ts`, `addresses.module.ts`, `app.module.ts`; `test/support/fake-prisma.ts` gains `address`. Tests: schema (trim, spaces, limits, key), service (newest first, paging, repeat by case and spaces, two users may share an address, remove own, someone else's is 404) and HTTP (signed out 401, 201 shape, 400 and 409 `fields.address`, 204, bad id 404). Commit: `feat(addresses): list, add and remove saved addresses`
3. **Docs.** `AGENTS.md` (addresses rules and structure), this plan's Result. No Postman section (user's call). Commit: `docs(addresses): record saved address rules`

## Tests

- Unit and HTTP (Vitest, Supertest with Prisma faked as in earlier features): the cases in step 2.
- End-to-end: none (agreed).

## Verification

- `npx prettier --check "src/**/*.ts" "test/**/*.ts"`, `npx oxlint`, `npm test`, `npm run build`, `npm run test:e2e` (existing flows still pass after the migration replay).
- Migration replayed on `THROW_AWAY_DB` (public schema), left as found.

## Result

Built 2026-12-30 on `feature/my-addresses`, one commit per step:

1. feat(addresses): add the addresses table. `Address` model and migration `20261230180000_add_addresses` (written, not applied to the dev database); `addresses` added to the throwaway database's cleanup lists (`OWNED_TABLES`, `emptyTables`).
2. feat(addresses): list, add and remove saved addresses. `src/addresses/` (schemas, service, controller, module), the fake database gains `address`. 18 tests: 4 schema, 8 service, 6 HTTP.
3. docs(addresses): record saved address rules. AGENTS.md "Saved addresses" section and structure line.

Checks: Prettier clean, lint clean, 490 unit and HTTP tests pass, build passes, `npm run test:e2e` 20 passed with every migration (the new one included) replayed on `THROW_AWAY_DB`, which was left with no tables or types.

Deviations from the plan:

- None in behaviour.
- The first e2e run, before `addresses` was on the cleanup list, couldn't drop `users` (the new table points at it) and left the Shoppa tables in the throwaway database. The next run cleared them and the database was confirmed empty.

Still to do:

- Apply `20261230180000_add_addresses` to the dev database (user's call); until then the address routes fail there.
- The mobile plan (`livelabs-mobile-demo/prompts/10-addresses.md`).
