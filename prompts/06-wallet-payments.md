# 06. Wallet and paying offers

Status: done
Branch: feature/wallet-payments
Date: 2026-12-29

## Goal

Every user has a wallet they can top up with mock money. A buyer pays an accepted offer from their wallet, in full or in instalments that add up to exactly the offer price. Shoppa holds the money on the order. When the buyer confirms delivery they pay anything left, and the full price moves to the shopper's wallet. The platform never pays out money it doesn't hold. A wallet never goes below zero, and a repeated request only counts once.

## Context

- Builds on `02-create-post.md` (post payment type and instalment preview), `04-offers.md` (offers, one per shopper per post) and `05-messaging.md` (each offer's conversation, `ChatEventsService`, socket rooms `user:<id>`).
- Money helpers: `src/posts/money.ts` (`splitAmount` puts extra kobo on the earliest payments today). Paging: `src/common/paging.ts`. Transactions already get 15 s (`src/prisma/prisma.service.ts`).
- Mobile plan: `livelabs-mobile-demo/prompts/08-wallet-payments.md`. Design and mockups: https://claude.ai/artifact/S2G8YK49rN1jafjswXk13o
- Project rules from the brief: no real card numbers, bank details, BVNs or ID documents; never store a full card number or CVV; sensitive bank details encrypted; a wallet never below zero, even with two payments at the same moment; the same payment or post sent twice only counts once; instalments add up to exactly the full price; users only see their own wallet.
- Skills: `nestjs-feature`.

## Decisions

User's answers (2026-12-29):

- **Recording money:** each wallet stores its balance (kobo, whole numbers) and every top-up, payment and payout writes a history row with the balance after it.
- **Held money:** stored on the order (`heldAmount`).
- **Top-up:** amount only and always succeeds, through a small payment-provider interface (`MockPaymentProvider`) that a real gateway could replace. No card or bank details anywhere.
- **Limits:** a top-up is ₦100 (default minimum) to ₦10,000,000. A wallet holds at most ₦10,000,000. A top-up that would go over is refused.
- **Account row:** each wallet gets a made-up 10-digit number at a fictional "Shoppa Demo" bank, stored encrypted (AES-256-GCM, key in `.env`), shown only to its owner.
- **Paying an offer creates the order.** At most one per post. That offer becomes `IN_PROGRESS`; every other offer on the post becomes `DECLINED`; the post becomes `IN_PROGRESS`. All in the same database transaction as the first payment.
- **Number of payments:** what the post chose (full, 2 or 3), split again from the **offer price**. Leftover kobo goes on the **last** payment (₦50,000 in 3 = 16,666.66 + 16,666.66 + 16,666.68).
- **Due dates:** 1st on the day the order is made, then +7 and +14 days. "Pay by" dates only: no reminders or overdue handling.
- **Paying several at once:** allowed, in order only. A request pays the next N unpaid payments.
- **Completing:** only the buyer. "Pay the rest and confirm" pays every unpaid payment, then moves the full held amount to the shopper's wallet, in one transaction. Order, offer and post become `COMPLETED`.
- **Post previews:** new posts put leftover kobo on the last payment too. Existing posts keep their stored split.
- **My posts:** filter gains `IN_PROGRESS`.
- **Declined shoppers** can still read their chat but can't send.
- **Tests:** unit tests for every money rule, plus end-to-end tests on `THROW_AWAY_DB` for the core flows and the safety checks.

Defaults:

- **Counted once:** every money request (top-up, pay, confirm) carries a `clientId` (a UUID the app makes once per action and reuses on retry). A `money_requests` row (unique per user and `clientId`) stores the action, a fingerprint of the request and the result. The same `clientId` again returns the stored result (200); the same `clientId` with a different request is 409 "Send the request again.". `POST /posts` gets the same protection with a `clientId` column on `posts` (unique per buyer).
- **Never below zero:** a debit is one conditional update (`balance = balance - x where id = ? and balance >= x`). If no row changed, the request fails with 409 and nothing is saved. Credits check the cap the same way. A database `CHECK (balance >= 0 AND balance <= 1000000000)` is the backstop.
- **Wallets are made on first use** (reading it, topping up, or receiving a payout), so existing users need no backfill.
- **Full payment** is stored as one order payment (position 1), so every order is paid the same way.
- **History titles:** top-ups "Wallet top-up"; payments "<category> · 1st of 3" (or "<category>" for full); payouts "<category> · payout".
- **Routes:** wallet under `/me/wallet`, orders under `/me/orders/:id`, paying an offer from its chat at `/me/conversations/:id/order`. An order or chat that isn't yours is 404, the same as a missing one.
- **Live updates:** `order:updated { conversationId, order }` goes to both people's socket rooms after every pay and confirm, so the shopper's chat updates without reloading.
- **Postman guide:** a short "Checking the shopper's wallet" section in `docs/postman-offers.md`.

## Scope

- In: schema and migration, rounding change, post `clientId`, wallet with encrypted account number, top-ups, history, paying an offer, paying in order, pay the rest and confirm, offer and post statuses, chat send block for declined offers, `order:updated` socket event, unit and end-to-end tests, AGENTS.md, Postman section.
- Out (for later): withdrawals, refunds, cancelling an order, reminders, overdue handling, a real gateway, blocking chats, push notifications, more currencies.

## API and data

**Schema** (migration `prisma/migrations/<timestamp>_add_wallets_and_orders`, written from the schema diff plus hand-written `CHECK`s, replayed on `THROW_AWAY_DB`, not applied to `DATABASE_URL`):

- `PostStatus`: add `IN_PROGRESS`. `OfferStatus`: add `IN_PROGRESS`, `DECLINED`, `COMPLETED`.
- `Post`: add `clientId String? @db.Uuid` (`client_id`), unique `(buyerId, clientId)`.
- `Wallet` (`wallets`): `id`, `userId` unique, `balance Int @default(0)`, `currency` (NGN), `accountNumberEnc` (`account_number_enc`, `iv:tag:ciphertext` base64), `accountNumberHash` unique (HMAC-SHA256, so two wallets never get the same number), timestamps. `CHECK (balance >= 0 AND balance <= 1000000000)`.
- `WalletTransaction` (`wallet_transactions`): `id`, `walletId`, `kind` (`TOP_UP` | `PAYMENT` | `PAYOUT`), `amount Int` (positive in, negative out), `balanceAfter`, `title`, `orderId?`, `orderPaymentId?`, `createdAt`. Index `(walletId, createdAt)`. Never updated or deleted.
- `MoneyRequest` (`money_requests`): `id`, `userId`, `clientId`, `action` (`TOP_UP` | `PAY` | `CONFIRM`), `fingerprint`, `result Json`, `createdAt`. Unique `(userId, clientId)`.
- `Order` (`orders`): `id`, `postId` unique, `offerId` unique, `buyerId`, `shopperId`, `priceAmount`, `currency`, `paymentType`, `status` (`ACTIVE` | `COMPLETED`), `heldAmount Int @default(0)`, `completedAt?`, timestamps. `CHECK (held_amount >= 0)`.
- `OrderPayment` (`order_payments`): `id`, `orderId`, `position`, `amount`, `dueOn @db.Date`, `paidAt?`. Unique `(orderId, position)`.

**`GET /me/wallet`**: 200 `{ "wallet": { "balanceAmount", "currency", "maxBalanceAmount": 1000000000, "account": { "bankName": "Shoppa Demo", "number": "9912345678" } } }`.

**`GET /me/wallet/transactions?page=&limit=`**: 200 `{ "transactions": [{ "id", "kind", "title", "amount", "balanceAfter", "orderId", "createdAt" }], "page", "limit", "total", "totalPages" }`, newest first.

**`POST /me/wallet/top-ups`** `{ "clientId", "amount": 20000 }` (whole naira):

- 201 `{ "transaction", "wallet" }`; 200 for a repeated `clientId`.
- 400 "Top up at least ₦100." / "Top up at most ₦10,000,000."; 409 "Your wallet can hold up to ₦10,000,000. You can add up to ₦X."; 429 over 10 a minute.

**`POST /me/conversations/:id/order`** `{ "clientId", "count": 1 }` (how many payments to pay now, from 1):

- Buyer of the chat only. Creates the order and its payments, pays the first `count`, updates the statuses.
- 201 `{ "order", "wallet" }`; 200 for a repeated `clientId`.
- 404 "Conversation not found."; 403 "Only the buyer can pay for this offer."; 409 "This post already has an order." / "This offer was declined."; 400 "Choose between 1 and 3 payments."; 409 "Not enough in your wallet." with `shortfallAmount`.

**`GET /me/orders/:id`**: buyer or shopper. 200 `{ "order": { "id", "postId", "offerId", "conversationId", "status", "priceAmount", "currency", "paymentType", "heldAmount", "paidAmount", "leftAmount", "payments": [{ "position", "amount", "dueOn", "paidAt" }], "completedAt", "createdAt" } }`.

**`POST /me/orders/:id/payments`** `{ "clientId", "count" }`: buyer only. Pays the next `count` unpaid payments in order. 201 `{ "order", "wallet" }`. 409 "Nothing is left to pay." / "This order is complete."; 400 "You can pay up to N more payments."; 409 not enough (as above).

**`POST /me/orders/:id/confirm`** `{ "clientId" }`: buyer only. Pays every unpaid payment, moves `heldAmount` to the shopper's wallet (a `PAYOUT` row), completes order, offer and post. 200 `{ "order", "wallet" }`. 409 not enough / "This order is complete.".

**Changed routes:**

- `POST /posts` takes an optional `clientId`; a repeat returns the first post (200).
- `GET /me/posts?status=IN_PROGRESS` is accepted.
- `GET /me/conversations/:id` gains `"order": <order> | null`; offers carry their new statuses.
- `POST /offers` on an `IN_PROGRESS` or `COMPLETED` post: 409 "This post isn't taking offers." (unchanged rule).
- `POST /me/conversations/:id/messages` on a declined offer: 403 "This offer was declined, so the chat is closed.".
- Socket: `order:updated { conversationId, order }`.

**Config:** `WALLET_ENCRYPTION_KEY` (32 bytes, base64) in `.env` and `.env.example` (a placeholder there), checked at start-up. Never logged.

The app picks up: every route above, the new statuses, `clientId` on posts, and the socket event.

## Steps

Each step is one commit. Stop after each and wait for the user to commit.

1. **Tables.** Files: `prisma/schema.prisma`, the migration (diff plus `CHECK`s), `test/e2e-support/` table lists, `test/support/fake-prisma.ts`. Check: replay on the throwaway database, try a negative balance (refused), drop what the run made. Commit: `feat(db): add wallets, orders and new statuses`
2. **Rounding and schedules.** `splitAmount` puts the extra on the last payment; `planOrderPayments(price, paymentType, today)` adds due dates. Files: `src/posts/money.ts` (+ spec), post tests that expected the old split. Commit: `feat(posts): put leftover kobo on the last payment`
3. **Posts count once.** `clientId` on `POST /posts`. Files: `src/posts/posts.schemas.ts`, `posts.service.ts`, `posts.controller.ts` (201 or 200), tests, `IN_PROGRESS` in the My posts filter. Commit: `feat(posts): count a repeated post once`
4. **Wallet and top-ups.** Files: `src/wallets/` (module, controller, service, `account-number.ts` with encryption and hashing, `mock-payment.provider.ts`, `money-requests.service.ts`), `src/config/` (key check), `.env.example`. Tests: encryption round trip and tamper refusal, unique numbers, lazy create, limits, cap, repeat and mismatched `clientId`, history order and paging, only your own wallet. Commit: `feat(wallet): add wallets and mock top-ups`
5. **Paying an offer.** Files: `src/orders/` (module, service, controller, response), `src/conversations/` (order on the chat, `POST /:id/order`, declined chat block), `src/offers/` (status checks), `ChatEventsService` (`order:updated`). Tests: order made with payments and due dates, statuses in one transaction, second offer refused, declined offer refused, shopper refused, not enough, debit and history rows, held amount. Commit: `feat(orders): pay an offer from the wallet`
6. **Paying in order and confirming.** Files: `src/orders/` (payments and confirm routes). Tests: next N in order, over the remaining count, nothing left, confirm pays the rest then pays the shopper the full price, completes all three statuses, payout row, repeats. Commit: `feat(orders): pay in order and confirm delivery`
7. **End-to-end money tests.** File: `test/wallet.e2e-spec.ts`. Scenarios below. Commit: `test(wallet): add money flow end-to-end tests`
8. **Docs.** `AGENTS.md` (money rules), this plan's Result, the Postman section. Commit: `docs(wallet): record money rules`

## Tests

- Unit: money helpers, account-number encryption, every service rule above (fake Prisma), and each controller over HTTP with real guards and pipes.
- End-to-end on `THROW_AWAY_DB` (only what the run made is dropped):
  - Buyer tops up, pays an offer in 3 payments (1st now), pays the 2nd, then pays the rest and confirms: the shopper's wallet gets exactly the offer price; the other offer is declined and its chat refuses a message; order, offer and post are completed.
  - Two payments sent at the same moment that the balance only covers once: one succeeds, one gets 409, the balance never goes below 0.
  - The same top-up and the same payment sent twice: counted once, the same result returned.
  - Nothing created or lost: total of all wallets plus all held amounts equals total top-ups, checked after every step.

## Verification

- `npm run lint`, `npm run format:check`, `npm run test`, `npm run build`: pass.
- `npm run test:e2e` on the throwaway database: pass; database left as it was.
- Manual: Postman top-up, pay, confirm as in the guide.

## Result

Built 2026-12-29 on `feature/wallet-payments`. The migration `20261229180000_add_wallets_and_orders` is written and replayed on the throwaway database; it is **not applied** to `DATABASE_URL`.

**Commits (made by the user)**
1. `feat(db): add wallets, orders and new statuses`: schema, migration with the four CHECKs, e2e table lists.
2. `test(auth): give password-checking tests more time`: two auth tests timed out under full-suite load (real argon2), now 15 s like the rate-limit test.
3. `feat(posts): put leftover kobo on the last payment`: `splitAmount` rounds down with the rest on the last; `planOrderPayments` with Lagos due dates.
4. `feat(posts): count a repeated post once`: optional `clientId` on `POST /posts`, 201 or 200.
5. `feat(wallet): add wallets and mock top-ups`: wallet, encrypted account number, `MoneyRequestsService`, `MockPaymentProvider`, `WALLET_ENCRYPTION_KEY` check.
6. `feat(orders): pay an offer from the wallet`: order creation, statuses, `GET /me/orders/:id`, `order` on the chat, declined chats closed, `order:updated`.
7. `feat(orders): pay in order and confirm delivery`: `/payments` and `/confirm`, order row locked first.
8. `fix(wallet): answer a repeat sent at the same moment with the first result`.
9. `test(wallet): add money flow end-to-end tests`.
10. `docs(wallet): record money rules`: AGENTS.md Wallet and orders section (and Posts, Offers, Chat, Testing, Security updates), this Result, "Checking the shopper's wallet" in `docs/postman-offers.md`.

**Changed from the plan**
- A failed money request now also checks whether a copy with the same `clientId` was saved meanwhile and returns its result. Found by the e2e test: two identical payments at once gave 201 and 409 "This post already has an order." (the copy waited on the post's lock and then found it taken, never reaching the unique `clientId`).
- Payments and confirmations lock the order row before anything else (`lockActive`), so one of each at the same moment take turns instead of deadlocking.
- Confirming when the shopper's wallet can't take the payout is 409 "The shopper's wallet is full, so this payment can't be released yet." (not in the plan).
- Wording: "You can pay up to N more payments."; a full-payment offer with `count` 2 is 400 "This offer is paid in one payment."; another `count` over the post's number of payments is "Choose between 1 and N payments."; "Your wallet is full. It can hold up to ₦10,000,000." when not even ₦100 fits.
- Payout history title: "<category> · payout".
- Order responses also carry `conversationId` (null only if the chat were gone).

**Routes as built**
- `GET /me/wallet` → `{ wallet: { balanceAmount, currency, maxBalanceAmount, account { bankName, number } } }`.
- `GET /me/wallet/transactions?page=&limit=` → `{ transactions: [{ id, kind, title, amount, balanceAfter, orderId, createdAt }], page, limit, total, totalPages }`.
- `POST /me/wallet/top-ups` `{ clientId, amount }` → 201 `{ transaction, wallet }`, 200 for a repeat.
- `POST /me/conversations/:id/order` `{ clientId, count }` → 201 `{ order, wallet }`, 200 for a repeat.
- `GET /me/orders/:id` → `{ order }`.
- `POST /me/orders/:id/payments` `{ clientId, count }` → 201 `{ order, wallet }`, 200 for a repeat.
- `POST /me/orders/:id/confirm` `{ clientId }` → 200 `{ order, wallet }`, first time and on a repeat.
- `GET /me/conversations/:id` gains `order`; `POST /posts` takes `clientId`; `GET /me/posts?status=IN_PROGRESS`; socket `order:updated { conversationId, order }`.

**Checks at close**
- Lint, Prettier (`src`, `test`), build: pass.
- Unit tests: 422 of 422 (99 more than the 323 at the end of chat).
- End-to-end on the throwaway database: 20 of 20 (3 new, money flows), run three times after the same-moment fix; database left empty.

**Later**
- Withdrawals to a bank, refunds, cancelling an order, payment reminders and overdue handling.
- A real payment gateway behind `PaymentProvider`.
- A shopper's list of their orders; push notifications for payments.
