# 04. Offers on a post

Status: done
Branch: feature/offers
Date: 2026-12-28

## Goal

A shopper (made through the API for now) can make one offer on someone else's open post, with a price and a message. Each offer opens a conversation whose first message is that message. The post's owner can page through the offers on their post.

## Context

- Builds on `03-my-posts.md` (`/me/posts`, page-number paging shape, same-404 rule, `PostStatus`) and `02-create-post.md` (money in minor units with `currency`, `money.ts`, per-user rate limits).
- Sign-up: `registerSchema` locks `goal` to `BUY`; the `UserGoal` enum already has `EARN`.
- Mobile plan: `livelabs-mobile-demo/prompts/05-offers.md`. Mockup: https://claude.ai/artifact/37pLPbiJ3Ri8jjjn5Y9ycU
- Expo docs (push-notifications/what-you-need-to-know.md, faq.md): from SDK 53, remote push isn't available in Expo Go (iPhone included); it needs a development build.
- Skills: `nestjs-feature`.

## Decisions

User's answers (2026-12-28):

- **Push notifications:** dropped from this feature (Expo Go can't receive them; no development build yet).
- **Shopper accounts:** made with the existing sign-up routes from Postman. Register accepts `goal` `EARN` as well as `BUY` (the app stays locked to "Buy stuff").
- **Who can offer:** any signed-in user except the post's owner.
- **One offer per shopper per post.** A second gets 409. Changing an offer is a later feature.
- **Price:** whole naira, ₦1 to ₦10,000,000 (the budget's limits); above the post's budget is allowed. Stored in kobo with `currency`.
- **Message:** required, trimmed, 1 to 500 characters. It becomes the conversation's first message.
- **Which posts:** `OPEN` only (409 otherwise).
- **List order:** newest first, 20 a page, page numbers (the `/me/posts` shape).
- **Status:** `OfferStatus` with `PENDING` only for now.
- **Tests:** unit tests plus a Supertest end-to-end test on the throwaway database.

Defaults:

- **Routes:** `POST /posts/:id/offers` (a shopper acting on someone else's post, so not under `/me`) and `GET /me/posts/:id/offers` (the owner's view).
- **Errors on offer:** missing post or non-UUID id 404 "Post not found."; own post 403 "You can't make an offer on your own post."; not open 409 "This post isn't taking offers."; repeat 409 "You've already made an offer on this post." (also caught from the unique index if two arrive at once).
- **Listing someone else's post's offers:** the same 404 as `GET /me/posts/:id`.
- **Shopper in the list:** `{ id, name, avatarUrl }` where `name` is first name plus last initial ("Adamu G."), built on the server so the full last name isn't sent.
- **Offer, conversation and first message** are saved in one nested write: all or nothing.
- **Conversation:** one per offer (`offerId` unique), holding `postId`, `buyerId` and `shopperId` so chat can list them later without joins through the offer.
- **Rate limit:** 10 offers a minute per user; listing uses the general 60.
- **Deletes:** deleting a post deletes its offers, their conversations and messages; deleting a user deletes their offers and conversations.

## Scope

- In: `EARN` at sign-up, the three tables and migration, make an offer, list a post's offers, tests, a Postman walk-through in this plan, AGENTS.md rules.
- Out (for later): push notifications, reading or sending chat messages, accepting or declining offers, changing or withdrawing an offer, a shopper's view of posts, listing a shopper's own offers.

## API and data

**Schema** (migration `prisma/migrations/<timestamp>_add_offers_and_conversations`, written from the schema diff, replayed on `THROW_AWAY_DB`, not applied to `DATABASE_URL`):

- `enum OfferStatus { PENDING }` (`offer_status`).
- `Offer` (`offers`): `id`, `postId`, `shopperId`, `priceAmount` (Int, smallest unit), `currency`, `status` (default `PENDING`), `createdAt`, `updatedAt`. Unique `(postId, shopperId)`; index `(postId, createdAt)`.
- `Conversation` (`conversations`): `id`, `offerId` (unique), `postId`, `buyerId`, `shopperId`, `createdAt`, `updatedAt`. Indexes on `buyerId` and `shopperId`.
- `Message` (`messages`): `id`, `conversationId`, `senderId`, `body`, `createdAt`. Index `(conversationId, createdAt)`.

**`POST /auth/register`**: `goal` may be `BUY` or `EARN` (default `BUY`). Bad value: "Choose a goal of BUY or EARN.".

**`POST /posts/:id/offers`** (signed in)
- Body: `{ "price": 48500, "message": "I can get all of these from Mile 12 today." }`.
- 201: `{ "offer": { "id", "postId", "priceAmount": 4850000, "currency": "NGN", "status": "PENDING", "conversationId", "createdAt" } }`.
- 400 with `fields` (`price`, `message`), 401, 403, 404, 409 as above, 429 over 10 a minute.

**`GET /me/posts/:id/offers?page=&limit=`** (signed in, post owner)
- 200: `{ "offers": [{ "id", "priceAmount", "currency", "status", "createdAt", "conversationId", "shopper": { "id", "name": "Adamu G.", "avatarUrl" } }], "page", "limit", "total", "totalPages" }`, newest first (`createdAt desc, id desc`), count and page in one transaction.
- 404 "Post not found." for a post that isn't the caller's.

The app picks up: the list route and its shape.

**Postman walk-through** (local, recorded here for the demo):
1. `POST /auth/otp/request` `{ phone }`, `POST /auth/otp/verify` `{ phone, code: <OTP_CODE> }` → `signupToken`.
2. `POST /auth/register` (multipart or JSON) with `signupToken`, names, email, password, `goal: EARN` → `accessToken`. Repeat for three shoppers.
3. As a buyer, find the post id (the app's post details, or `GET /me/posts`).
4. As a shopper: `POST /posts/<id>/offers` with `Authorization: Bearer <shopper accessToken>`.

## Steps

Each step is one commit. Stop after each and wait for the user to commit.

1. **Shopper sign-up.** Files: `src/auth/auth.schemas.ts`, its spec. Commit: `feat(auth): let the API register shoppers`
2. **Tables.** Files: `prisma/schema.prisma`, the migration, `test/e2e-support/` table and enum lists. Check: replay on the throwaway database, then drop what the run made. Commit: `feat(db): add offers, conversations and messages`
3. **Make an offer.** Files: `src/offers/` (module, `offers.controller.ts`, `offers.service.ts`, `offers.schemas.ts`, `offer.response.ts`), `src/app.module.ts`, `test/support/fake-prisma.ts`. Tests: rules, each refusal, the nested write, the repeat race, rate limit. Commit: `feat(offers): make an offer on a post`
4. **List a post's offers.** Files: `src/offers/` (`my-post-offers.controller.ts` or a route on the same controller), the response mapper. Tests: paging, order, shopper name, ownership 404. Commit: `feat(offers): list the offers on my post`
5. **End-to-end test.** File: `test/offers.e2e-spec.ts`. Commit: `test(offers): add offers end-to-end test`
6. **Docs.** `AGENTS.md`, this plan's Result. Commit: `docs(offers): record offer rules`

## Tests

- Unit: `offers.schemas.spec.ts`, `offers.service.spec.ts`, `offers.controller.spec.ts` (HTTP, real guards and pipe, fake Prisma), the register schema.
- End-to-end (`test/offers.e2e-spec.ts`): a buyer posts; a shopper signs up with `EARN` and offers; Postgres has the offer, its conversation and the first message from the shopper; the buyer lists it with the shopper's short name; refusals: own post, repeat, completed post, a non-owner listing.

## Verification

- `npm run lint`, `npm run format:check`, `npm run test`, `npm run build`: pass.
- `npm run test:e2e` on the throwaway database: all pass, database empty afterwards.

## Result

Built 2026-12-28 on `feature/offers`.

**Commits**
1. `feat(auth): let the API register shoppers`: `goal` accepts `BUY` or `EARN` ("Choose a goal of BUY or EARN."); the app is unchanged.
2. Tables: `offers`, `conversations`, `messages`, `offer_status`; migration `20261228190000_add_offers_and_conversations`. Replayed on `THROW_AWAY_DB` only; not applied to `DATABASE_URL`. (Committed with the message of step 1; the content is the tables.)
3. and 4. `feat(offers): make an offer and list the offers on my post`: one commit, since both routes share the service, controller and tests. Paging and the id check moved to `src/common/paging.ts` and `src/common/uuid.ts`, shared with My posts.
5. `test/offers.e2e-spec.ts`, plus the new tables in `emptyTables`.
6. AGENTS.md: Offers section, `/me` vs plain paths for acting on others' records, short names, shared paging, goal at register, push not built.

**Routes as built**
- `POST /posts/:postId/offers` → 201 `{ offer: { id, postId, priceAmount, currency, status, conversationId, createdAt } }`.
- `GET /me/posts/:postId/offers?page=&limit=` → `{ offers: [{ id, priceAmount, currency, status, createdAt, conversationId, shopper: { id, name, avatarUrl } }], page, limit, total, totalPages }`.
- Messages: "Enter your price.", "Enter your price in whole naira.", "Enter a price of at least ₦1.", "Your price can be at most ₦10,000,000.", "Write a message to the buyer.", "Your message can be at most 500 characters.", "You can't make an offer on your own post.", "This post isn't taking offers.", "You've already made an offer on this post.", "Post not found.".

**Checks at close**
- Lint, Prettier, build: pass.
- Unit tests: 247 of 247.
- End-to-end on the throwaway database: 17 of 17 (4 new); database empty afterwards.

**Later**
- Push notifications for new offers (needs an Expo development build).
- Reading and sending chat messages; accepting, declining, changing or withdrawing an offer.
- A shopper's view of open posts and of their own offers; a shopper sign-up in the app.
- Whether only `EARN` accounts may offer (any account but the owner can, for now).
