# 05. Realtime messaging between buyer and shopper

Status: done
Branch: feature/messaging
Date: 2026-12-28

## Goal

The buyer and the shopper on an offer can chat in its conversation: text and up to 4 photos a message, in real time over socket.io while the app is open. Each message records when it was read; opening a chat marks the other person's messages read. Each person can list their chats, newest activity first, with unread counts. Only the two people in a chat can read or send in it.

## Context

- Builds on `04-offers.md`: every offer already has one `Conversation` (`postId`, `buyerId`, `shopperId`) whose first `Message` is the offer's message.
- Uploads: `src/uploads/` (`CloudinaryService`, image pipes, `POST /uploads/item-image` with 20 a minute per user). Paging: `src/common/paging.ts`. Ids: `src/common/uuid.ts`. Short names: `shortName` in `src/offers/offer.response.ts`. Full post shape: `src/posts/post.response.ts`.
- Packages: `@nestjs/websockets` and `@nestjs/platform-socket.io` 12.7.6 (the installed Nest version), which bring `socket.io` 4.8.
- Mobile plan: `livelabs-mobile-demo/prompts/06-messaging.md`. Mockup: https://claude.ai/artifact/JpQPFG5K3pPnHre7qRaejo
- Skills: `nestjs-feature`.

## Decisions

User's answers (2026-12-28):

- **Sending:** REST saves a message (`POST`), then the server pushes it to both people over socket.io. Receiving is socket.io; the socket never carries a send.
- **Read tracking:** `readAt` on each message (empty = unread). Opening a chat marks all the other person's unread messages read in one update, and both people are told over the socket, so the sender's ticks turn from grey (sent) to purple (read).
- **List order:** chats sort by their latest message, newest first; a new message moves its chat to the top live.
- **Limits:** text up to 1,000 characters, up to 4 photos a message, at least one of the two. Photos PNG or JPEG up to 5 MB, uploaded as soon as they're picked, to Cloudinary `shoppa/messages`, fitted within 1280 px (not cropped).
- **"View details":** both people can load the conversation's post in full (the app opens the same full-details sheet as My posts). No offers list in chat.
- **Paging:** chats 20 a page, messages 30 a page, both newest first with page numbers (the shape every list uses); the app drops repeats when new messages shift a page.
- **Rate limits:** 30 messages a minute per user; photo uploads share the 20-a-minute upload limit.
- **Socket sign-in:** the access token is checked on connect; bad or missing tokens are refused. The server disconnects a socket when its token expires; the app refreshes and reconnects, then reloads what's on screen.
- **Push notifications:** still out (Expo Go).
- **Tests:** unit tests only (no end-to-end test for this feature).
- **Postman guide:** `docs/postman-offers.md` gains a section on chatting as the shopper through the API, using the same routes the app uses: find the chat, read its messages, upload a photo, send (with `clientId`), mark read.

Defaults:

- **Routes** sit under `/me/conversations` (the caller's own chats). Someone outside the chat, a missing chat and a bad id all get the same 404 "Conversation not found.".
- **Repeat sends:** each send carries a `clientId` (a UUID the app makes). A second send with the same `clientId` from the same person returns the first message instead of saving another, so the app can retry safely and match its faded bubble to the saved one.
- **Photos in a message** must be links from our own Cloudinary `shoppa/messages` folder (as items are checked against `shoppa/items`); width and height are stored so the app can size bubbles before the picture loads.
- **Last message time:** `Conversation.lastMessageAt`, set when a message is saved (in the same transaction) and filled in for existing chats by the migration from their newest message.
- **What "unread" means:** messages from the other person with no `readAt`. Each chat in the list carries its `unreadCount`; `GET /me/conversations/unread` gives how many chats have any (for the tab dot).
- **Socket rooms:** each socket joins `user:<id>`. Events go to both people's rooms, so every device a person has open stays in step.
- **Socket events (server → app):** `message:new` `{ conversationId, message }`; `messages:read` `{ conversationId, readerId, readAt }`. Nothing is accepted from the app over the socket.
- **Deletes:** deleting a message deletes its photo rows.

## Scope

- In: schema and migration, message photo upload, chat list, unread count, one chat with its post, messages list, send, mark read, socket gateway, unit tests, AGENTS.md rules, a chat section in the Postman guide.
- Out (for later): push notifications, blocking a chat (Figma "…" menu), cancelled offers, payments, editing or deleting messages, typing indicators, online status, chats outside offers.

## API and data

**Schema** (migration `prisma/migrations/<timestamp>_add_message_read_and_photos`, written from the schema diff plus the backfill, replayed on `THROW_AWAY_DB`, not applied to `DATABASE_URL`):

- `Message`: `body` becomes optional (`String?`, photo-only messages); add `readAt DateTime?` (`read_at`), `clientId String? @db.Uuid` (`client_id`), unique `(senderId, clientId)`; index `(conversationId, readAt)`.
- `MessageImage` (`message_images`): `id`, `messageId`, `url`, `width`, `height`, `position` (0-3), `createdAt`. Unique `(messageId, position)`. Cascade on message delete.
- `Conversation`: add `lastMessageAt DateTime` (`last_message_at`); indexes `(buyerId, lastMessageAt)` and `(shopperId, lastMessageAt)` replace the single-column ones. Backfill: each chat's newest message time, else its `createdAt`.
- Making an offer sets `lastMessageAt` with its first message.

**`POST /uploads/message-image`** (signed in, multipart `image`)

- 201: `{ "url": "https://res.cloudinary.com/.../shoppa/messages/...", "width": 1280, "height": 960 }`.
- Same refusals and messages as item photos; 20 a minute per user (shared).

**`GET /me/conversations?page=&limit=`**

- 200: `{ "conversations": [{ "id", "post": { "id", "category" }, "other": { "id", "name": "Adamu G.", "avatarUrl" }, "role": "BUYER" | "SHOPPER", "lastMessage": { "id", "body", "imageCount", "mine", "createdAt" }, "unreadCount", "lastMessageAt" }], "page", "limit", "total", "totalPages" }`, ordered `lastMessageAt desc, id desc`.

**`GET /me/conversations/unread`**

- 200: `{ "conversations": 2 }` (chats with at least one unread message for the caller).

**`GET /me/conversations/:id`**

- 200: `{ "conversation": { "id", "role", "other": { "id", "name", "avatarUrl" }, "offer": { "id", "priceAmount", "currency", "status" }, "post": <the full post shape from GET /me/posts/:id> } }`.
- 404 "Conversation not found.".

**`GET /me/conversations/:id/messages?page=&limit=`** (limit default 30, max 50)

- 200: `{ "messages": [{ "id", "clientId", "senderId", "mine", "body", "images": [{ "url", "width", "height" }], "createdAt", "readAt" }], "page", "limit", "total", "totalPages" }`, newest first.

**`POST /me/conversations/:id/messages`**

- Body: `{ "clientId": "<uuid>", "body": "Is this the brand you want?", "images": [{ "url", "width", "height" }] }`; `body` trimmed, 1 to 1,000 characters when sent; `images` 0 to 4; at least one of them.
- 201: `{ "message": { ...as listed } }` (200 with the first one for a repeated `clientId`). Then `message:new` to both people.
- 400 with `fields`: "Write a message or add a photo.", "Your message can be at most 1,000 characters.", "Add up to 4 photos.", "Upload the photo again." (a link not from our folder). 404, 429 over 30 a minute.

**`POST /me/conversations/:id/read`**

- 200: `{ "read": 3, "readAt": "..." }`: the other person's unread messages now read. Then `messages:read` to both people when any changed.

**Socket.io** (same host and port, path `/socket.io`):

- Connect with `auth: { token: "<accessToken>" }`. Refused (`connect_error` with message `unauthorized`) when missing, bad or expired. When the token runs out the server sends `session:expired`, then closes the socket (the client sees reason `io server disconnect`; socket.io can't carry a custom reason).
- Events as listed in Defaults.

The app picks up: every route above, both socket events, the `clientId` rule.

## Steps

Each step is one commit. Stop after each and wait for the user to commit.

1. **Tables.** Files: `prisma/schema.prisma`, the migration (diff plus backfill), `test/e2e-support/` table lists, `src/offers/offers.service.ts` (sets `lastMessageAt`), `test/support/fake-prisma.ts`. Check: replay on the throwaway database, check the backfill, then drop what the run made. Commit: `feat(db): add message read time, photos and chat order`
2. **Message photo upload.** Files: `src/uploads/` (Cloudinary method and folder check, route), tests. Commit: `feat(uploads): upload message photos`
3. **Chats.** Files: `src/conversations/` (module, controller, service, response mappers, schemas), `src/app.module.ts`. Routes: list, unread, one chat with its post. Tests: order, unread counts, short names, role, last message, the 404 rule. Commit: `feat(chat): list my chats and open one`
4. **Messages.** Files: `src/conversations/` (messages routes and service). Routes: list, send, mark read. Tests: paging, `mine`, photo rules, repeat `clientId`, `lastMessageAt`, read only the other person's, 404 rule, rate limit. Commit: `feat(chat): send, list and read messages`
5. **Realtime.** Install `@nestjs/websockets` and `@nestjs/platform-socket.io`. Files: `src/conversations/chat.gateway.ts` (token check, rooms, expiry), an events service the message routes call, `src/main.ts` if the adapter needs it. Tests: refused without a valid token, joins the user's room, emits to both rooms on send and read, disconnects at expiry. Commit: `feat(chat): push messages and reads over socket.io`
6. **Docs.** `AGENTS.md`, this plan's Result, and a "Chatting as the shopper" section in `docs/postman-offers.md`: log in as the shopper, `GET /me/conversations` to find the chat (or take `conversationId` from the offer), optional `POST /uploads/message-image` (form-data `image`), `POST /me/conversations/:id/messages` with a new `clientId`, `POST /me/conversations/:id/read`, the refusals table, and how to watch it arrive live in the app. Commit: `docs(chat): record chat rules`

## Tests

- Unit: schemas, services and controllers (HTTP, real guards and pipes, fake Prisma), the gateway with a fake socket server and a real `socket.io-client` against an app on a random port.
- No end-to-end test (user's choice).

## Verification

- `npm run lint`, `npm run format:check`, `npm run test`, `npm run build`: pass.
- `npm run test:e2e` still passes on the throwaway database (offers now set `lastMessageAt`); database empty afterwards.

## Result

Built 2026-12-28 and 2026-12-29 on `feature/messaging`.

**Commits**
1. `feat(db): add message read time, photos and chat order`: `messages.read_at`, `messages.client_id` (unique per sender), optional `body`, `message_images`, `conversations.last_message_at` with its backfill; migration `20261228210000_add_message_read_and_photos`. Replayed and the backfill checked on `THROW_AWAY_DB` only; not applied to `DATABASE_URL`. Offers now date the chat with its first message.
2. `feat(uploads): upload message photos`: `POST /uploads/message-image`. Item and chat photos share one 20-a-minute limit per user (`PHOTO_UPLOAD_LIMIT`). All photo pipes and their tests now live in `src/uploads/image-file.pipe(.spec).ts` (user's request).
3. `feat(chat): list my chats and open one`: `src/conversations/`, list, unread count, one chat with its post.
4. `feat(chat): send, list and read messages`: message routes, `clientId` repeats, `ChatEventsService` (no socket code, so the routes work without the gateway).
5. `feat(chat): push messages and reads over socket.io`: `ChatGateway`, `TokenService.readAccess`, `TokenService` exported from `AuthModule`. The slow log-in rate-limit test got a 15-second limit after timing out once under full-suite load.
6. `docs(chat): record chat rules`: AGENTS.md Chat section, this Result, "Chatting as the shopper" in `docs/postman-offers.md` (and its wrong "see step 7" fixed to step 6).

**Changed from the plan**
- Token expiry: socket.io can't send a custom close reason, so the server emits `session:expired` and then disconnects (the client sees `io server disconnect`). Both plans were updated.
- `POST /me/conversations/:id/read` with nothing unread returns `{ read: 0, readAt: null }` and sends no event.
- A `clientId` already used in another chat is 409 "Send the message again." (the plan didn't cover it).

**Routes as built**
- `POST /uploads/message-image` → 201 `{ url, width, height }`.
- `GET /me/conversations?page=&limit=` → `{ conversations: [{ id, post { id, category }, other { id, name, avatarUrl }, role, lastMessage { id, body, imageCount, mine, createdAt } | null, unreadCount, lastMessageAt }], page, limit, total, totalPages }`.
- `GET /me/conversations/unread` → `{ conversations }`.
- `GET /me/conversations/:id` → `{ conversation: { id, role, other, offer { id, priceAmount, currency, status }, post } }`.
- `GET /me/conversations/:id/messages?page=&limit=` (30 default, 50 max) → `{ messages: [{ id, clientId, senderId, mine, body, images [{ url, width, height }], createdAt, readAt }], page, limit, total, totalPages }`.
- `POST /me/conversations/:id/messages` `{ clientId, body?, images? }` → 201 `{ message }`, 200 for a repeated `clientId`.
- `POST /me/conversations/:id/read` → 200 `{ read, readAt }`.
- Socket `/socket.io`, `auth: { token }`: `message:new`, `messages:read`, `session:expired`; refused with `connect_error` "unauthorized".
- Messages: "Write a message or add a photo.", "Your message can be at most 1,000 characters.", "Add up to 4 photos.", "Upload the photo again.", "Send the message again.", "Conversation not found.".

**Checks at close**
- Lint, Prettier, build: pass.
- Unit tests: 323 of 323 (76 new across steps 1 to 5), including the socket with a real `socket.io-client`.
- End-to-end on the throwaway database: 17 of 17 (none new, by the user's choice); database empty afterwards.

**Later**
- Push notifications for new messages (needs an Expo development build).
- Blocking a chat (Figma "…" menu), cancelled offers, payments from the chat.
- Editing or deleting messages, typing and online indicators.
- Cleaning up chat photos uploaded but never sent.
