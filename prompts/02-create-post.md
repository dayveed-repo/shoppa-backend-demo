# 02. Create a post

Status: approved
Branch: feature/create-post
Date: 2026-12-28

## Goal

A signed-in buyer can post a shopping list: a category, a list of items (each with an optional photo), a required note, a budget in naira with optional instalments (2 or 3), and a delivery address. The API stores it so shoppers can make offers in a later feature.

## Context

- Builds on `01-auth.md`: `JwtAuthGuard` (every route signed-in unless `@Public()`), `ZodValidationPipe`, `CloudinaryService` (profile photos, PNG/JPEG checked by contents, 5 MB), the Prisma error filter and the throttler.
- Mobile plan for the same feature: `livelabs-mobile-demo/prompts/03-create-post.md`. Flow follows the Figma "Create Post" section (17 screens). Parts not in Figma are mocked up at https://claude.ai/artifact/N6XtPiDWUunWCeHCvjXjhS.
- Read: `AGENTS.md`, the `nestjs-feature` and `nestjs-data` skills.

## Decisions

User's answers (2026-12-28):

- Categories are a fixed list in the mobile app, but the API stores the category as a plain string, because the list may change.
- Each post has a list of items: a name and an optional picture.
- The note is required, at most 250 characters.
- Budget is a number greater than 1, in naira only for now. After the budget the buyer can choose instalments (2 or 3), which split the budget into payments.
- Delivery address: chosen from a sheet with 5 fixed, real public Nigerian addresses, with the user's current location first (only if it's free: it is, see the mobile plan).
- Listing posts and viewing a post are out of scope.

Answered one by one (2026-12-28):

- **Budget:** whole naira, ₦1 to ₦10,000,000 (0 is refused). Stored in an `Int` in the currency's smallest unit (kobo for NGN; ₦10,000,000 = 1,000,000,000, under the `Int` limit).
- **Money field names (changed 2026-12-28):** currency-neutral, so another currency (e.g. USD in cents) can be added later without renaming: `budgetAmount` (`budget_amount`) on the post with its `currency` (`NGN` now), and `amount` on each instalment, both in the currency's smallest unit.
- **Payment type (added 2026-12-28):** each post has a `paymentType`: `FULL` (full payment), `TWO_INSTALMENTS` or `THREE_INSTALMENTS`, for now. Stored as a Prisma enum `PaymentType`; adding a type later is a small migration.
- **Instalments:** the API works out the split and stores one `PostInstalment` row per payment (position, amount). Uneven splits put the extra kobo on the earliest payments; the amounts always add up to the budget. `FULL` = no rows.
- **Item photos upload as each item is added**, through their own route, which returns the photo's link. The post then sends links, not files. Photos of abandoned posts stay in Cloudinary unused (clean-up is for later).
- **Items:** 1 to 50 per post; names 1 to 80 characters. Photos PNG or JPEG by contents, up to 5 MB, resized to 512 × 512 in `shoppa/items`. A post only accepts photo links from our own Cloudinary `shoppa/items` folder.
- **Category:** any text, 1 to 60 characters; no server-side list.
- **Address:** text only, up to 200 characters (no coordinates).
- **Rate limits:** 10 posts and 20 photo uploads a minute per user, on top of the general 60 a minute.
- **End-to-end test:** yes, creating a post is a critical flow (Supertest on the throwaway DB, Cloudinary mocked).

## Scope

- In: the post tables and migration (written, not applied), `POST /uploads/item-images`, `POST /posts`, instalment split, tests, AGENTS.md rules.
- Out (for later): listing posts, viewing one post, editing or deleting, offers, payments, address search ("Add new address").

## API and data

`POST /uploads/item-images` (signed in), `multipart/form-data` with one file `image`: PNG/JPEG by contents, 5 MB. Response `201`: `{ url }` (Cloudinary `secure_url` in `shoppa/items`, 512 × 512). Errors: `400` wrong type or no file, `413` over 5 MB, `429`, `503` "We couldn't upload your photo. Please try again.".

`POST /posts` (signed in), JSON:

```json
{
  "category": "Grocery (food stuffs)",
  "note": "Help me blend the pepper all together",
  "budget": 50000,
  "paymentType": "TWO_INSTALMENTS",
  "deliveryAddress": "Ikeja City Mall, 174/194 Obafemi Awolowo Way, Alausa, Ikeja, Lagos",
  "items": [{ "name": "Tomatoes", "imageUrl": "https://res.cloudinary.com/<cloud>/image/upload/.../shoppa/items/abc.jpg" }, { "name": "Prawns" }]
}
```

| Field | Rule |
| --- | --- |
| `category` | trimmed, 1-60 chars |
| `note` | trimmed, 1-250 chars |
| `budget` | whole naira, integer 1 to 10,000,000 |
| `paymentType` | `FULL`, `TWO_INSTALMENTS` or `THREE_INSTALMENTS` |
| `deliveryAddress` | trimmed, 1-200 chars |
| `items` | 1-50; `name` trimmed 1-80 chars; `imageUrl` optional, must be an https link in our Cloudinary `shoppa/items` folder |

Response `201`: `{ post: { id, category, note, budgetAmount, currency: "NGN", paymentType, instalments: [{ position, amount }], deliveryAddress, status: "OPEN", items: [{ id, name, imageUrl, position }], createdAt } }`.

Errors: `400` with `message` and `fields` (as today), `401` signed out, `429` too many posts.

Schema (Prisma, snake_case tables as usual):

- `Post`: `id` uuid, `buyerId` → `User`, `category` String, `note` String, `budgetAmount` Int (smallest unit), `currency` String default `"NGN"`, `paymentType` enum `PaymentType { FULL TWO_INSTALMENTS THREE_INSTALMENTS }`, `deliveryAddress` String, `status` enum `PostStatus { OPEN }`, `createdAt`, `updatedAt`. Index on `buyerId, createdAt`.
- `PostItem`: `id`, `postId` → `Post` (cascade delete), `name`, `imageUrl` String?, `position` Int.
- `PostInstalment`: `id`, `postId` → `Post` (cascade delete), `position` Int, `amount` Int (smallest unit of the post's currency). Unique on `postId, position`.

Migration: `prisma/migrations/<timestamp>_add_posts/migration.sql`, written with `prisma migrate diff`, not applied unless you say so.

## Steps

Each step is one commit. Stop after each and wait for the user to commit.

1. Post models and migration file. Files: `prisma/schema.prisma`, `prisma/migrations/...`. Check: migration replayed on the throwaway DB, then its tables dropped. Commit: `feat(db): add posts, items and instalments`.
2. Rules: budget (whole naira to smallest unit, limits), instalment split, the request schema (category, note, address, items, our-Cloudinary photo links). Files: `src/posts/posts.schemas.ts`, `src/posts/money.ts`, specs. Commit: `feat(posts): add post rules and instalment split`.
3. Item photos: `CloudinaryService.uploadImage(file, folder)` shared by avatars and items, and `POST /uploads/item-images` (20 a minute per user). Files: `src/uploads/*`, specs. Commit: `feat(uploads): upload item photos`.
4. `POST /posts`: controller, service (one transaction for post, items and instalments; buyer from the token), 10 a minute per user. Files: `src/posts/*`, `src/app.module.ts`, specs. Commit: `feat(posts): create a post`.
5. End-to-end test: upload a photo, create posts with and without photos and instalments, validation errors, a photo link from elsewhere refused, signed out. Files: `test/posts.e2e-spec.ts`. Commit: `test(posts): add create post end-to-end test`.
6. Docs: AGENTS.md posts rules (money as whole numbers in the smallest unit with a `currency`, instalment rows, photo links only from our folder), plan Result. Commit: `docs(posts): record post rules`.

## Tests

- Unit: budget limits and conversion to the smallest unit; split for 1/2/3 instalments incl. uneven amounts (sum always equals the budget); request schema (trimming, limits, item photo links); upload route (type, size, 503); service (post, items and instalments saved together, buyer from the token); controllers over HTTP (400s, 401, 413, 429).
- End-to-end: on `THROW_AWAY_DB`, Cloudinary mocked.

## Verification

`npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`; a manual `POST /posts` against the built API on the throwaway DB.

## Result

Done 2026-12-28 on `feature/create-post`. All six steps built; the user committed each one.

- Step 1: `Post`, `PostItem`, `PostInstalment`, enums `PostStatus` and `PaymentType`. Migration `20261228130000_add_posts`, written with `prisma migrate diff` from the last committed schema, replayed on the throwaway database, not applied to the dev database. Money columns renamed at the user's request before commit: `budgetAmount` (`budget_amount`) and `amount`, smallest unit, with `currency`.
- Step 2: `src/posts/money.ts` (whole naira to kobo, `splitAmount`, `planInstalments`) and `src/posts/posts.schemas.ts` (trimmed text, limits, plain messages, photo-link shape).
- Step 3: one upload path for avatars and item photos (`CloudinaryService.upload`, `createImageFilePipe`); `POST /uploads/item-images`. Differences from the plan:
  - Photo errors (avatar too) now answer in the shared `message` and `fields` shape, not plain text. The app already reads that shape.
  - Rate limits count per user when signed in (`UserThrottlerGuard`), per IP otherwise. `AccessTokenGuard` now runs before the rate limit so the user is known.
- Step 4: `POST /posts`, nested create (post, items, instalments together). The service checks photo links against our own cloud name (`isOwnItemImage`), not only their shape. A token whose account is gone gets 401 instead of a 500 (`P2003`).
- Step 5: `test/posts.e2e-spec.ts`, 6 tests; e2e uses the real photo-link check with uploads mocked.
- Checks at close: unit 183 of 183, e2e 13 of 13 (throwaway database empty afterwards), lint, Prettier and build pass.
- Not checked: a real upload to Cloudinary (needs a signed-in user on the dev database); it gets tried from the phone in the mobile feature.
- Left for later: removing item photos that were uploaded for a post never sent.
