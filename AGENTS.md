# Shoppa API

Backend for Shoppa. A buyer posts a shopping list with a budget, agrees a price with a shopper in chat, and pays from their wallet. The mobile app (Expo) lives in `../livelabs-mobile-demo` and is this API's only client.

This is a demo project for an interview: keep it small, correct and well tested rather than broad.

This file is the project's memory: it holds every decision that is still true. Plans in `prompts/` are history.

## Product terms

Use these names in code, routes and copy so both repos say the same thing.

- **Buyer**: posts a list and pays. **Shopper**: shops the list and gets paid. One account can be either.
- **List**: items plus a budget. **Offer**: a shopper's price for a list, agreed in **chat**.
- **Wallet**: each user's balance. Paying for an agreed list moves money from the buyer's wallet.

## Project facts

- NestJS 12, TypeScript `strict`, ESM (`"type": "module"`). Relative imports end in `.js`; `__dirname` doesn't exist (use `import.meta.dirname`).
- HTTP adapter: Express (scaffold default).
- Package manager: npm. Lint: oxlint (type-aware). Format: Prettier. Tests: Vitest, so mocks are `vi.fn()`, not `jest.fn()`.
- Database: PostgreSQL through Prisma ORM 7 (see Database).
- Config: `@nestjs/config`, global, reads `.env`.
- `GET /health` returns `{ "status": "ok" }`.
- Auth: phone + password, JWT access tokens and rotating refresh tokens (see Auth). Plan: `prompts/01-auth.md`.
- Realtime: socket.io (`@nestjs/websockets`, `@nestjs/platform-socket.io`) on the API's own port at `/socket.io`, for chat and order updates (see Chat). Plan: `prompts/05-messaging.md`.
- Money is mock money: wallets, top-ups through a mock payment provider, and orders that hold what the buyer pays (see Wallet and orders). Plan: `prompts/06-wallet-payments.md`.
- Push notifications are not built: remote push needs an Expo development build, which the app doesn't have yet (Expo Go only). Don't add sending code until a plan asks for it.

## Commands

Check `package.json` before running a script.

| Task | Command |
| --- | --- |
| Install | `npm install` |
| Dev server | `npm run start:dev` |
| Build | `npm run build` |
| Lint | `npm run lint` |
| Format | `npm run format` |
| Unit tests | `npm run test` |
| End-to-end tests | `npm run test:e2e` (needs `THROW_AWAY_DB`, see Testing) |
| Coverage | `npm run test:cov` |
| Regenerate Prisma client | `npm run db:generate` (also runs on install and before build) |
| Write a migration (not applied) | `npm run db:migrate:create -- --name <name>` |
| Apply migrations | `npm run db:migrate:deploy` (**only when the user says so**) |
| Browse data | `npm run db:studio` |

## NestJS

Nest 12 is likely newer than what you remember. Don't write Nest APIs from memory: load the matching skill in `.claude/skills/` (`nestjs`, `nestjs-feature`, `nestjs-data`, `nestjs-auth`, `nestjs-testing`, `nestjs-production`) and read the docs page it links. https://docs.nestjs.com/llms.txt indexes the docs.

Nest has first-party packages for most backend needs. Check them before adding another library or writing your own: config (`@nestjs/config`), auth (`@nestjs/authentication`, `@nestjs/authorization`), OpenAPI (`@nestjs/swagger`), WebSockets for chat (`@nestjs/websockets`), rate limiting (`@nestjs/throttler`), idempotency keys for payments (`@nestjs/idempotency`), health (`@nestjs/terminus`), events (`@nestjs/event-emitter`), queues (`@nestjs/bullmq`).

Validation: **Zod** with `@Body({ schema })`, `@Query`, `@Param`. The global pipe (`src/common/validation.pipe.ts`) answers 400 with `message` (plain sentences, show the first) and `fields` (`{ field: message }`). Write messages a user can act on ("Enter your first name."). Shared field rules live in `src/common/fields.ts` and `src/common/phone.ts`: reuse them, don't redefine a phone or password rule.

## Database

PostgreSQL with Prisma ORM **7** (`prisma@7`, `@prisma/client@7`, `@prisma/adapter-pg`). Prisma 8 is a different API: don't upgrade or follow Prisma 8 docs. Read the v7 docs (https://www.prisma.io/docs/v7) and the Nest guide (https://docs.nestjs.com/data/prisma.md), plus the rules in the `nestjs-data` skill.

- Schema: `prisma/schema.prisma`. CLI config: `prisma7.config.ts` (reads `DATABASE_URL` from `.env`). Migrations: `prisma/migrations/`.
- The generated client is in `src/generated/prisma/` (gitignored, never edited). Import from `../generated/prisma/client.js`.
- `PrismaService` (`src/prisma/`) is the one client. Feature modules import `PrismaModule` and inject it; never `new PrismaClient()`.
- Every model change ships with a migration file written by `db:migrate:create`, in the same commit as the schema change. Never apply migrations, `db push` or reset any database unless the user says so in that conversation.
- Models: singular PascalCase (`ShoppingList`), fields camelCase, tables mapped to snake_case plural with `@@map`. IDs are `String @id @default(uuid())`. Every model has `createdAt` and `updatedAt`.
- Money columns are `Int` in minor units (or `BigInt` if a total can pass 2^53). Never `Float` or `Decimal` for money. Name them without a currency (`budgetAmount`, `amount`, not `budgetKobo`) and keep an ISO `currency` column beside them (`NGN` for now), so another currency needs no rename.
- Timestamps are UTC (`@db.Timestamptz`).
- Scope by owner in the `where` clause (`{ id, buyerId: user.id }`), not after loading.
- Wallet and payment writes run in `prisma.$transaction`, never awaiting an outside HTTP call inside one.
- Map unique violations (`P2002`) to 409 and not-found (`P2025`) to 404 instead of checking first. Check first only to avoid wasted work (register checks before uploading a photo), and still map `P2002`.
- Never return Prisma models directly: map to a response type.

## Structure

Group code by feature, not by file type.

```
src/
  main.ts              # bootstrap and global setup
  app.module.ts        # composes feature and infrastructure modules only
  common/              # guards, pipes, filters, paging.ts, uuid.ts (small, focused files)
  config/              # environment config and validation
  generated/prisma/    # generated Prisma client (gitignored)
  prisma/              # PrismaModule + PrismaService
  health/              # GET /health
  auth/                # sign-up, log in, tokens, guard, @Public, @CurrentUser, password reset (/me/password)
  users/               # GET and PATCH /users/me, user response mapping
  uploads/             # Cloudinary, photo file checks (image-file.pipe.ts), POST /uploads/item-images and /message-image
  posts/               # POST /posts, GET /me/posts(/:id), money and instalment rules
  offers/              # POST /posts/:postId/offers, GET /me/posts/:postId/offers
  conversations/       # chats and messages under /me/conversations, chat events, socket gateway
  wallets/             # /me/wallet, top-ups, account-number encryption, money requests (counted once)
  orders/              # paying an offer (/me/conversations/:id/order), /me/orders/:id, payments, confirm
  addresses/           # saved delivery addresses under /me/addresses
  <feature>/
    <feature>.module.ts
    <feature>.controller.ts
    <feature>.service.ts
    <feature>.service.spec.ts
    dto/ or <feature>.schemas.ts
test/                  # end-to-end tests (*.e2e-spec.ts), fixtures/
  setup-env.ts         # fixed config for every test run
  support/             # unit-test helpers (in-memory Prisma stand-in)
  e2e-support/         # throwaway database setup, e2e app
prisma/                # schema.prisma and migrations/
prompts/               # feature plans (history)
```

Create code with the CLI so files are named and registered consistently: `npx nest g resource <name>`, or `npx nest g module|controller|service <name>`.

## Conventions

- Controllers handle HTTP only. Business rules go in services; queries go in repositories or services, never controllers.
- Constructor injection only. Never `new` a provider.
- A module exports only what other modules inject. No catch-all shared module, no barrel files, no circular module imports.
- Validate every body, query and param.
- Never return database entities. Map to a response type in one place per resource.
- Throw Nest HTTP exceptions (`NotFoundException`, etc.) for client errors, not plain `Error`.
- Read configuration through `@nestjs/config`, not scattered `process.env`.
- Use the Nest `Logger`, never `console.log`. Avoid `any`.
- Money is stored and computed in integer minor units (kobo/cents), never floats. Wallet changes run in a transaction and are recorded as ledger entries, so a balance can always be explained.
- Changing a route or response shape means updating the mobile app's API types in the same feature.
- A user's own records live under `/me/...` (e.g. `/me/posts`), always filtered by the token's user. Plain resource paths (`/posts`, `/posts/:id`) are kept for views other users will get later, with their own response fields.
- Lists page by number: query `page` (from 1, default 1) and `limit` (1 to 50, default 20); response `{ <items>, page, limit, total, totalPages }`. A page past the end is an empty list with the real total. Read the count and the page in one `$transaction` and order by a unique tie-breaker after the sort field (e.g. `createdAt desc, id desc`). Use `src/common/paging.ts` (`pagingQuerySchema`, extended for filters; `skipFor`; `pageInfo`), not a new copy.
- A user acting on someone else's record uses the plain path (`POST /posts/:postId/offers`); the owner's view of the same records goes under `/me` (`GET /me/posts/:postId/offers`).
- Show other users by short name (`shortName`: "Adamu G.") with id and photo only, never their full last name, phone or email.
- Reading one of the caller's own records: a missing record, someone else's, and a malformed id all answer the same 404, so ids can't be probed. Check ids with `UUID` from `src/common/uuid.ts`.

## Auth

- Every route needs `Authorization: Bearer <access token>` (global `AccessTokenGuard`). Open a route with `@Public()`; read the caller with `@CurrentUser()` (`{ id }`).
- Access tokens: JWT, 1 hour, `JWT_ACCESS_SECRET`, audience `shoppa:access`. Refresh tokens: random, stored as SHA-256 only, 30 days, one use (refresh deletes and replaces in one statement), deleted on log out. Sign-up pass: JWT, 30 minutes, its own secret and audience.
- Passwords: argon2id via `PasswordService`. Never return or log `passwordHash`; responses go through `toUserResponse`.
- Phones are stored E.164 (`+234…`), emails trimmed and lowercased. Nigeria only for now.
- Log in answers a wrong password and an unknown phone with the same 401. Code and log-in routes are limited to 5 a minute per IP (`@Throttle`); the default is 60.
- Verification code is the fixed `OTP_CODE` until an SMS service is chosen.
- `goal` at register is `BUY` (default) or `EARN`. The app only sends `BUY`; shopper (`EARN`) accounts are made through the API (Postman) until the app has a shopper sign-up. Nothing yet restricts actions by goal.
- Rate limits count signed-in requests per user and signed-out ones per IP (`UserThrottlerGuard`, which runs after `AccessTokenGuard`). Keep that guard order.
- Profile: `PATCH /users/me`, multipart, every field optional (`firstName`, `lastName`, `email`, `avatar` file) with the sign-up rules. Nothing sent is 400 "Change something to save.". The phone can't be changed and is ignored if sent. The email is checked before the photo uploads (the user's own email isn't a clash), so a taken email (409 `fields.email`, through `taken()` in `auth.service.ts`) never leaves a stray photo. No photo removal, no email verification yet.
- Forgot password is signed-in only (`PasswordResetController`, `/me/password`): `code` (fixed `OTP_CODE`, nothing sent), `verify` `{ code }` gives a reset pass, then `POST /me/password` `{ resetToken, password }`. Code checking is `AuthService.checkCode`, shared with sign-up. Confirming the password is the app's job; the same password as before is allowed. Only the general limit applies.
- Reset pass: JWT, 30 minutes, signed with `JWT_ACCESS_SECRET` under its own audience `shoppa:password-reset` (`ResetTokenService`), so it never works as an access token or the other way round. It carries its issue time in ms and works once: a pass issued before `users.password_changed_at` is refused (401 "Your code has expired. Request a new one."), as are another user's pass and an expired one.
- Saving a new password writes the hash and `passwordChangedAt` and deletes every refresh token of the user in one `$transaction`, then issues this phone a new pair, so other phones are signed out (their access tokens run out within the hour).

## Posts

- `POST /posts` (JSON) saves a post with its items and instalment rows in one nested write. The buyer is always the token's user, never a body field. An optional `clientId` (UUID, unique per buyer) makes a repeat return the first post with 200 instead of 201.
- Budget: whole naira from the app (₦1 to ₦10,000,000), stored ×100 as `budgetAmount` with `currency`. Conversions and splits live in `src/posts/money.ts` only.
- `paymentType` is `FULL`, `TWO_INSTALMENTS` or `THREE_INSTALMENTS`. `FULL` has no instalment rows; otherwise one row per payment (position from 1), split with `splitAmount`: every part is rounded down and the last takes what's left, so the rows always add up to the budget (posts made before 2026-12-29 keep the older extra-on-earliest split).
- Category is free text (1 to 60 characters); the app owns the list. Note 1 to 250, address 1 to 200 (text only), 1 to 50 items with names 1 to 80, positions from 0.
- Item photos upload first through `POST /uploads/item-images` (PNG/JPEG by contents, 5 MB, 512 × 512 in `shoppa/items`, 20 a minute per user). A post only accepts photo links that `CloudinaryService.isOwnItemImage` confirms are in our own account and folder; others get 400 under `items.<i>.imageUrl`.
- 10 posts a minute per user. Photos uploaded for a post that is never sent stay in Cloudinary; cleaning them up is a later feature.
- `PostStatus` is `OPEN`, `IN_PROGRESS` (an offer was paid) or `COMPLETED` (the buyer confirmed delivery). Only orders change it (see Wallet and orders). `GET /me/posts?status=` takes any of the three.
- `GET /me/posts?status=&page=&limit=` lists the buyer's posts newest first as summaries (`toPostSummary`: no note, items or instalments, plus `itemCount`). `GET /me/posts/:id` returns `{ post }` in the same shape as `POST /posts` (`toPostResponse`), or 404 "Post not found." (`PostsService.findMine`). Both use the general 60-a-minute limit.

## Saved addresses

- `GET /me/addresses?page=&limit=` (newest first, 20 a page), `POST /me/addresses` `{ address }` (201 `{ address }`), `DELETE /me/addresses/:id` (204). Every query is scoped to the token's user; a missing id, someone else's or a non-UUID is 404 "Address not found."
- Text only (no label or coordinates): trimmed, runs of spaces and line breaks become one space (`tidyAddress`), 5 to 200 characters, errors under `fields.address`.
- No limit on how many. The same address twice is refused per user through the stored `address_key` (lowercased, single spaces; unique with `user_id`): 409 `{ message, fields: { address } }` "You've already saved this address." Two people may save the same address.
- Removing deletes the row for good. Posts keep their own copy of the text (`delivery_address`), so a saved address is never linked to a post or order. The app saves an address from the post flow through the same `POST`; a post's current location is never saved.
- General 60-a-minute limit only. Unit and HTTP tests only, by the user's choice (`src/addresses/*.spec.ts`). No Postman section.

## Offers

- `POST /posts/:postId/offers` `{ price, message }`: any signed-in user except the post's owner (403 "You can't make an offer on your own post."), on an `OPEN` post only (409 "This post isn't taking offers."), one per shopper per post (409 "You've already made an offer on this post.", also from the `(postId, shopperId)` unique index on a race). A missing post or bad id is 404 "Post not found.". 10 a minute per user.
- Price: whole naira, ₦1 to ₦10,000,000 (the budget's limits; above the post's budget is allowed), stored ×100 as `priceAmount` with `currency`. Message: trimmed, 1 to 500 characters.
- One nested write saves the offer, its `Conversation` (one per offer: `offerId` unique, plus `postId`, `buyerId`, `shopperId`) and the message as the conversation's first `Message` from the shopper. All or nothing.
- `OfferStatus`: `PENDING`; `IN_PROGRESS` when the buyer pays it; `DECLINED` when another offer on the post is paid; `COMPLETED` when the buyer confirms delivery. Paying is the only way an offer is accepted.
- `GET /me/posts/:postId/offers?page=&limit=`: the post owner's paged list, newest first, each `{ id, priceAmount, currency, status, createdAt, conversationId, shopper: { id, name, avatarUrl } }`. Anyone else gets the same 404 as `GET /me/posts/:id`.
- Not built yet: withdrawing offers, push notifications, a shopper's list of posts or of their own offers.

## Chat

- One chat per offer, between the post's buyer and the shopper who offered. Only those two can see it: every chat route checks `inChat(userId)` (`buyerId` or `shopperId`), and anyone else, a missing chat or a bad id gets the same 404 "Conversation not found.".
- `GET /me/conversations?page=&limit=`: the caller's chats, 20 a page, by `lastMessageAt desc, id desc`. Each row: `post { id, category }`, `other` (short name), `role` (`BUYER`/`SHOPPER`), `lastMessage { id, body, imageCount, mine, createdAt }`, `unreadCount`, `lastMessageAt`. `GET /me/conversations/unread` → `{ conversations }` (chats with anything unread). `GET /me/conversations/:id` → `{ conversation: { id, role, other, offer, order, post } }`, the post in the `GET /me/posts/:id` shape and `order` null until the offer is paid.
- Messages: `GET /me/conversations/:id/messages` (30 a page by default, newest first), `POST /me/conversations/:id/messages` `{ clientId, body?, images? }`, `POST /me/conversations/:id/read`. Responses map through `toMessageResponse`, with `mine` set for the viewer.
- A declined offer's chat stays readable, but sending in it is 403 "This offer was declined, so the chat is closed." (either side).
- A message is trimmed text (up to 1,000 characters), up to 4 photos, or both, never neither. Photos upload first through `POST /uploads/message-image` (5 MB, PNG/JPEG, fitted within 1280 px, uncropped, in `shoppa/messages`), which returns `{ url, width, height }`; a message only takes links `CloudinaryService.isOwnMessageImage` accepts.
- `clientId` (a UUID the app makes per send) is unique per sender. A repeat returns the first message with 200 and no event; one used in another chat is 409 "Send the message again.". Saving a message and moving `Conversation.lastMessageAt` happen in one transaction.
- Read state is `Message.readAt`. Marking read sets it, with one time, on the other person's unread messages only (`unreadFor(userId)`: sender not the caller, `readAt` empty).
- 30 messages a minute per user. Item and chat photo uploads share one 20-a-minute limit per user (`PHOTO_UPLOAD_LIMIT`, a fixed throttler key).
- Realtime only pushes: sends and reads always go through REST. Services call `ChatEventsService` (no socket code), which `ChatGateway` plugs into at start-up. Events go to each person's room `user:<id>`, so all their devices get them: `message:new` `{ conversationId, message }`, `messages:read` `{ conversationId, readerId, readAt }`, and `order:updated` `{ conversationId, order }` after every payment and confirmation.
- The socket connects with `auth: { token: <access token> }`, checked before the connection is accepted (`connect_error` "unauthorized"). At the token's expiry the server emits `session:expired` and disconnects; the app refreshes and reconnects. The socket accepts nothing from the app.

## Wallet and orders

- **Mock money only.** Never take, store or log real card numbers, CVVs, bank details, BVNs or ID documents. Top-ups go through `PaymentProvider` (`MockPaymentProvider`, every charge succeeds); a real gateway would replace it without touching wallet code.
- One wallet per user, made on first use (`WalletsService.ensure`, called before a money transaction, never inside one). Balance in kobo, ₦0 to ₦10,000,000 (`MAX_BALANCE_AMOUNT`); the database's CHECK refuses anything outside.
- Account row: a made-up 10-digit "Shoppa Demo" number per wallet, stored only AES-256-GCM encrypted (`iv:tag:ciphertext`) plus an HMAC hash that keeps numbers unique (`AccountNumberCipher`). Keys come from `WALLET_ENCRYPTION_KEY` (32 bytes base64); changing it makes stored numbers unreadable. Only the owner ever sees their number.
- Balances only move through `WalletsService.credit` and `debit`: one conditional `updateMany` each (`balance >= total` to take, `balance <= cap - amount` to add). Zero rows changed is a 409 and nothing is saved, so two requests at the same moment can't take a wallet below ₦0. Never read a balance, compute, and write it back.
- Every move writes `wallet_transactions` rows (`TOP_UP`, `PAYMENT`, `PAYOUT`; signed `amount`; `balanceAfter`; a title), never updated or deleted. A debit for several payments is one update with one row per payment.
- Every money request (`POST /me/wallet/top-ups`, `/me/conversations/:id/order`, `/me/orders/:id/payments`, `/me/orders/:id/confirm`) carries a `clientId` and runs through `MoneyRequestsService.once`: the work and a `money_requests` row with its result are saved in one transaction. A repeat returns the stored result (200); the same `clientId` with a different request is 409 "Send the request again."; a failed request saves nothing. If a copy sent at the same moment saved first, the loser returns its result whatever error it hit.
- Paying an offer (buyer only, 403 for the shopper) creates the order, at most one per post. In one transaction: the post goes `OPEN` → `IN_PROGRESS` first (its lock makes a second payment wait, then 409 "This post already has an order."), the offer `PENDING` → `IN_PROGRESS`, the post's other pending offers → `DECLINED`, the order and its payments are made, and the first `count` are paid.
- Order payments: what the post chose (1, 2 or 3), split from the offer price with `planOrderPayments` (leftover kobo on the last), due on the Lagos order day then +7 and +14 days. Pay-by dates only: no reminders or overdue handling. Paying is always the next unpaid ones in order, early allowed.
- Shoppa holds what the buyer pays on the order (`heldAmount`, 0 to the price by CHECK). Confirming (buyer only) pays everything unpaid, credits the whole held amount to the shopper as one `PAYOUT`, and sets order, offer and post to `COMPLETED`, all in one transaction; short is 409 with `shortfallAmount` and nothing changes. The platform never pays out more than it holds.
- Payments and confirmations lock the order row first (`lockActive`), so they take turns instead of deadlocking. A completed order answers 409 "This order is complete.".
- Money errors: 409 `{ message: "Not enough in your wallet.", shortfallAmount }`; 409 "Your wallet can hold up to ₦10,000,000. You can add up to ₦X." (or "Your wallet is full…"); 409 "The shopper's wallet is full, so this payment can't be released yet.".
- Limits: top-ups ₦100 to ₦10,000,000 whole naira, 10 a minute per user. Payment `count` 1 to 3.
- Orders are seen by their buyer and shopper only (`GET /me/orders/:id`, the same 404 for anyone else). Wallets have no route but the caller's own.
- Not built yet: withdrawals, refunds, cancelling an order, reminders, overdue handling, a real gateway, other currencies.

## Testing

- Unit tests sit beside the code as `*.spec.ts` and mock external dependencies, `PrismaService` included (override it in `Test.createTestingModule`, or use `test/support/fake-prisma.ts`). Write them for every critical or important rule as it is built (wallet balance, payment, offer acceptance, permissions), and run them before the step is called done.
- All test runs get fixed config from `test/setup-env.ts`, never the developer's `.env`. Cloudinary uploads are always mocked; the photo-link check stays real in e2e.
- End-to-end tests live in `test/` and run the real app with Supertest against the **throwaway database** (`THROW_AWAY_DB`, in `.env` or the environment), never `DATABASE_URL`. The run applies every migration first and drops what it created at the end (`test/e2e-support/`). In it: work in `public`, never create or drop a schema, refuse to run if it holds tables this project didn't create. Write them only for the critical flows agreed with the user:
  - Sign-up (code, verify, register with and without a photo, taken phone and email) and log in (log in, `/users/me`, refresh rotation, log out). `test/auth.e2e-spec.ts`.
  - Create a post (item photo upload, post with and without photos, each payment type, bad fields, a photo link from elsewhere, signed out). `test/posts.e2e-spec.ts`.
  - Listing and viewing your own posts has unit and HTTP tests only (`src/posts/my-posts.*.spec.ts`), by the user's choice.
  - Offers (a shopper signs up with `EARN` and offers; offer, conversation and first message in Postgres; the buyer's paged list with short names; own post, repeat, completed post; only the owner can list). `test/offers.e2e-spec.ts`.
  - Chat has unit and HTTP tests only, by the user's choice (`src/conversations/*.spec.ts`). The socket is tested with a real `socket.io-client` against the app on a random port (`chat.gateway.spec.ts`).
  - Profile and password reset have unit and HTTP tests only, by the user's choice (`src/users/*.spec.ts`, `src/auth/reset-token.*`, `src/auth/password-reset.*`).
  - Money (pay an offer in 3, pay the 2nd, pay the rest and confirm, the shopper gets the full price, the other offer's chat closed; two payments at the same moment the balance covers once; the same top-up and payment sent twice at once; after every step, wallets plus held amounts equal top-ups). `test/wallet.e2e-spec.ts`. Only Postgres shows what happens at the same moment: the fake database runs one request at a time.
- `test/support/fake-prisma.ts` supports interactive `$transaction(fn)`: on a throw every table goes back to how it was. `test/support/seed.ts` makes users, posts and offers for order tests.
- New tables go into `OWNED_TABLES`/`OWNED_TYPES` (`test/e2e-support/throwaway-db.ts`) and `emptyTables` (`e2e-app.ts`) in the same commit as their migration's tests.
- Never run tests, scripts or manual checks against `DATABASE_URL`: it is the user's dev database.
- Add or update tests for every behaviour change. Never mark a check passed without running it.

## Security

- Never commit `.env` or secrets. Keep `.env.example` current (names, no values).
- Protect non-public routes with guards. Check ownership in the service (a buyer only sees their own lists and wallet).
- Never log passwords, tokens, wallet details or personal data.
- Sensitive details are encrypted at rest (wallet account numbers, see Wallet and orders). Never store a full card number or CVV, even a made-up one.

## Git and commits

The user makes every commit and creates every branch. Never run `git add`, `git commit`, `git push`, `git switch -c` or any other command that changes git history or branches.

- Each major feature gets its own branch from the default branch (`main`), named `feature/<short-kebab-name>`; fixes use `fix/<name>`, chores `chore/<name>`. Propose the name in the plan.
- Break every plan into steps that are each one commit. After each step, stop and give: the files changed, the checks that passed, and a suggested message in Conventional Commits form (`feat(wallet): add balance endpoint`). Wait until the user says they've committed before starting the next step.

## How we build features

For a new feature or a change across several files. Small fixes and questions skip this.

1. **Understand.** Read the code involved. Open an earlier plan only if this feature builds directly on it (pick by file name). Load the matching Nest skill and read the docs it points to.
2. **Ask.** If a real decision is unclear (scope, API shape, data model, money rules), ask with the question panel, two to four options with the recommended one first, batched into one round. Pick defaults for the rest and list them. If a decision in this file looks wrong, raise it instead of changing it.
3. **Plan.** Copy `prompts/TEMPLATE.md` to `prompts/NN-feature-name.md` (next number) and fill it in, including the branch name and the commit-sized steps. The plan must be self-contained, so a fresh session can build it from this file plus the plan alone.
4. **IMPORTANT: stop and wait.** Write no code until the user approves the plan. On approval, set `Status: approved` and ask the user to create the branch.
5. **Build** one step at a time, following "Git and commits". If a step turns out wrong, stop and explain instead of redesigning.
6. **Close out.**
   - Run the plan's Verification and give the report described under Reporting.
   - Add a short `## Result` to the plan and set `Status: done`.
   - Update this file: put each lasting decision in the section it belongs to. Replace rules that are no longer true instead of appending. Keep this file under 200 lines.

## Reporting

End every piece of work that changes code with this report. Use these headings in this order and leave out empty ones.

- **Done:** one line on the outcome, then the files changed and what changed in each.
- **Verified:** each check with ✅ or ❌ and its evidence (command output). List what wasn't checked as ❌ with the reason.
- **Commit:** the suggested commit message (and branch, if new).
- **You need to:** numbered actions only the user can take (keys, env values, commits).
- **Test it yourself:** numbered steps from a fresh start, ending with `Expected:` and what the user should see.
- **Notes:** defaults picked, trade-offs, and anything left for later.

## Before finishing a task

Lint, unit tests and build pass (and `test:e2e` when an e2e test exists for the area touched).

## Ask first

- Adding or upgrading dependencies.
- Changing the database schema. Schema changes go in the plan; migration files are written but never applied unless the user says so.
- Changing public routes or response shapes.
- Deleting data.
