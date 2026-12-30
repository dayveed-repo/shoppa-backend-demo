# Making an offer from Postman

Shoppers don't have screens in the app yet, so offers are made, and the
shopper's side of the chat is run, through the API. This guide walks through it
in Postman: log in as a buyer to find a post, log in as a shopper, make the
offer, then chat with the buyer as the shopper. The offer shows on the post in
the app (My posts → the post → Offers), and the chat in the app's Messages tab.

## Before you start

- **Backend running:** `npm run start:dev`. It listens on `PORT` from `.env` (3000 by default).
- **Database up to date:** the offers tables come from the migration
  `20261228190000_add_offers_and_conversations`, and chat's read times and
  photos from `20261228210000_add_message_read_and_photos`, wallets and
  orders from `20261229180000_add_wallets_and_orders`, and password reset
  from `20261230120000_add_password_changed_at`. Until they're applied to the
  database in `DATABASE_URL`, those routes fail with a 500.
- **`WALLET_ENCRYPTION_KEY` in `.env`:** without it the backend won't start
  (see `.env.example` for how to make one).
- **A buyer with a post:** sign up in the app and post a list.
- **A shopper account:** the three sample shoppers already in the dev database:

  | Shopper      | Phone       | Email                      |
  | ------------ | ----------- | -------------------------- |
  | Adamu Garba  | 08031234601 | adamu.shopper@example.com  |
  | Chioma Nwosu | 08031234602 | chioma.shopper@example.com |
  | Tunde Bello  | 08031234603 | tunde.shopper@example.com  |

  They share the sample password `Shopper123` (demo data only). To make
  another shopper, sign up through the API with `"goal": "EARN"` (see
  "Making a new shopper" at the end).

> Calling from your phone or another computer? Use the PC's network address
> (the one in the app's `EXPO_PUBLIC_API_URL`) instead of `localhost`.

## 1. Set up Postman

Create an **environment** (top right → Environments → +) called `Shoppa local`
with these variables, and select it:

| Variable         | Initial value           |
| ---------------- | ----------------------- |
| `baseUrl`        | `http://localhost:3000` |
| `buyerToken`     | _(leave empty)_         |
| `shopperToken`   | _(leave empty)_         |
| `postId`         | _(leave empty)_         |
| `conversationId` | _(leave empty)_         |
| `orderId`        | _(leave empty)_         |

Every request below sends JSON: in **Body**, choose **raw** and **JSON**.
Signed-in requests need a header: in **Authorization**, choose **Bearer Token**
and enter the variable shown, e.g. `{{shopperToken}}`.

## 2. Log in as the buyer

**POST** `{{baseUrl}}/auth/login`

```json
{
  "phone": "<the buyer's phone, e.g. 08031234567>",
  "password": "<the buyer's password>"
}
```

The phone can be typed any common Nigerian way (`0803…`, `+234 803…`).

**200** answer:

```json
{
  "accessToken": "eyJhbGciOi…",
  "refreshToken": "c0dL…",
  "user": { "id": "…", "firstName": "Ada", "goal": "BUY", "…": "…" }
}
```

To save the token automatically, add this under the request's **Scripts →
Post-response**:

```js
pm.environment.set('buyerToken', pm.response.json().accessToken);
```

Wrong phone or password: **401** "Phone number or password is incorrect."

## 3. Find the post's id

**GET** `{{baseUrl}}/me/posts`, Bearer `{{buyerToken}}`

The answer lists the buyer's posts, newest first:

```json
{
  "posts": [
    {
      "id": "3f1c…",
      "category": "Grocery (food stuffs)",
      "budgetAmount": 5000000,
      "status": "OPEN",
      "…": "…"
    }
  ],
  "page": 1,
  "limit": 20,
  "total": 1,
  "totalPages": 1
}
```

Copy the `id` of an `OPEN` post into the `postId` variable, or save the newest
one with a Post-response script:

```js
pm.environment.set('postId', pm.response.json().posts[0].id);
```

Amounts are in kobo: `5000000` is ₦50,000.

## 4. Log in as a shopper

**POST** `{{baseUrl}}/auth/login`

```json
{
  "phone": "08031234601",
  "password": "Shopper123"
}
```

Post-response script:

```js
pm.environment.set('shopperToken', pm.response.json().accessToken);
```

The answer's `user.goal` is `EARN`.

## 5. Make the offer

**POST** `{{baseUrl}}/posts/{{postId}}/offers`, Bearer `{{shopperToken}}`

```json
{
  "price": 48500,
  "message": "I can get all of these from Mile 12 today."
}
```

- `price` is **whole naira** as a number (not text): ₦1 to ₦10,000,000. It may
  be above the buyer's budget.
- `message` is 1 to 500 characters. It becomes the first message in the chat
  between this shopper and the buyer.

**201** answer:

```json
{
  "offer": {
    "id": "9a2e…",
    "postId": "3f1c…",
    "priceAmount": 4850000,
    "currency": "NGN",
    "status": "PENDING",
    "conversationId": "c71b…",
    "createdAt": "2026-12-28T15:02:00.000Z"
  }
}
```

The offer, its conversation and the first message are saved together. To chat
next (step 7), save the chat's id with a Post-response script:

```js
pm.environment.set('conversationId', pm.response.json().offer.conversationId);
```

**When it's refused**

| Status | Message                                                               | Why                                                  |
| ------ | --------------------------------------------------------------------- | ---------------------------------------------------- |
| 400    | e.g. "Enter a price of at least ₦1.", "Write a message to the buyer." | A field is wrong; `fields` names it.                 |
| 401    |                                                                       | No token, or it expired (see step 6).                |
| 403    | "You can't make an offer on your own post."                           | Logged in as the post's buyer.                       |
| 404    | "Post not found."                                                     | Wrong `postId`.                                      |
| 409    | "You've already made an offer on this post."                          | One offer per shopper per post. Use another shopper. |
| 409    | "This post isn't taking offers."                                      | The post isn't `OPEN`.                               |
| 429    |                                                                       | More than 10 offers in a minute. Wait a minute.      |

Repeat steps 4 and 5 with the other shoppers to get several offers on the post.

## 6. When a token expires

Access tokens last 1 hour. A **401** on a signed-in request means log in again
(step 2 or 4), or swap the refresh token for a new pair:

**POST** `{{baseUrl}}/auth/refresh`

```json
{ "refreshToken": "<refreshToken from the login answer>" }
```

The answer has a new `accessToken` and `refreshToken`; the old refresh token
stops working. Log in allows 5 tries a minute.

## 7. Chatting as the shopper

These are the same routes the app uses for chat. Stay logged in as the shopper
(Bearer `{{shopperToken}}` on every request). Have the buyer open the chat in
the app (My posts → the post → the message bubble on your offer, or the
Messages tab) to watch your messages arrive live.

### Find the chat

If you saved `conversationId` in step 5, skip this. Otherwise:

**GET** `{{baseUrl}}/me/conversations`

```json
{
  "conversations": [
    {
      "id": "c71b…",
      "post": { "id": "3f1c…", "category": "Grocery (food stuffs)" },
      "other": { "id": "…", "name": "Ada O.", "avatarUrl": null },
      "role": "SHOPPER",
      "lastMessage": {
        "id": "…",
        "body": "I can get all of these from Mile 12 today.",
        "imageCount": 0,
        "mine": true,
        "createdAt": "2026-12-28T15:02:00.000Z"
      },
      "unreadCount": 0,
      "lastMessageAt": "2026-12-28T15:02:00.000Z"
    }
  ],
  "page": 1,
  "limit": 20,
  "total": 1,
  "totalPages": 1
}
```

Chats with the newest message come first. `unreadCount` is how many of the
buyer's messages you haven't read. Save the first chat's id:

```js
pm.environment.set('conversationId', pm.response.json().conversations[0].id);
```

**GET** `{{baseUrl}}/me/conversations/{{conversationId}}` gives the chat's
header: the buyer, your offer and the post in full.

### Read the messages

**GET** `{{baseUrl}}/me/conversations/{{conversationId}}/messages`

```json
{
  "messages": [
    {
      "id": "…",
      "clientId": null,
      "senderId": "…",
      "mine": true,
      "body": "I can get all of these from Mile 12 today.",
      "images": [],
      "createdAt": "2026-12-28T15:02:00.000Z",
      "readAt": null
    }
  ],
  "page": 1,
  "limit": 30,
  "total": 1,
  "totalPages": 1
}
```

Newest first, 30 a page (`?page=2` for older ones). `readAt` is when the other
person read the message; it's `null` until then.

### Add a photo (optional)

**POST** `{{baseUrl}}/uploads/message-image`, Body → **form-data**, key
`image` set to **File**, then choose a PNG or JPEG (up to 5 MB).

```json
{
  "url": "https://res.cloudinary.com/…/shoppa/messages/….jpg",
  "width": 1280,
  "height": 960
}
```

Keep the whole answer: it goes into the message's `images` as is. Photos are
shrunk to fit 1280 px, never cropped.

### Send a message

**POST** `{{baseUrl}}/me/conversations/{{conversationId}}/messages`

```json
{
  "clientId": "{{$guid}}",
  "body": "I found the brand you wanted. Is this the one?",
  "images": [
    {
      "url": "https://res.cloudinary.com/…/shoppa/messages/….jpg",
      "width": 1280,
      "height": 960
    }
  ]
}
```

- `clientId` is a new UUID for each message. Postman's `{{$guid}}` makes one per
  request. Sending the same `clientId` again returns the first message with
  **200** instead of posting it twice (that's how the app retries safely).
- `body` is up to 1,000 characters; `images` up to 4. Either can be left out,
  not both.

**201** answer: `{ "message": { … } }` in the shape above, with `mine: true`.
The buyer's app gets it straight away if the app is open, and the chat moves to
the top of their Messages tab.

### Mark the buyer's messages read

**POST** `{{baseUrl}}/me/conversations/{{conversationId}}/read` (no body)

```json
{ "read": 2, "readAt": "2026-12-28T15:10:00.000Z" }
```

Every unread message from the buyer is now read, and the ticks under them turn
purple in the buyer's app. With nothing unread the answer is
`{ "read": 0, "readAt": null }`.

### When it's refused

| Status | Message                                         | Why                                                            |
| ------ | ----------------------------------------------- | -------------------------------------------------------------- |
| 400    | "Write a message or add a photo."               | No `body` and no `images` (spaces alone don't count).          |
| 400    | "Your message can be at most 1,000 characters." | `body` is too long.                                            |
| 400    | "Add up to 4 photos."                           | More than 4 `images`.                                          |
| 400    | "Upload the photo again."                       | A photo link not from `/uploads/message-image`, or a bad size. |
| 400    | "Send the message again."                       | `clientId` isn't a UUID.                                       |
| 400    | "Choose a PNG or JPEG image."                   | The upload isn't a PNG or JPEG (by its contents).              |
| 401    |                                                 | No token, or it expired (see step 6).                          |
| 403    | "This offer was declined, so the chat is closed." | The buyer paid another shopper's offer on this post.         |
| 404    | "Conversation not found."                       | Wrong id, or you're not the buyer or shopper in the chat.      |
| 409    | "Send the message again."                       | That `clientId` was already used in another chat.              |
| 413    |                                                 | The photo is over 5 MB.                                        |
| 429    |                                                 | More than 30 messages, or 20 photos, in a minute.              |

## 8. Checking the shopper's wallet

Once the buyer pays your offer in the app, the chat gets an order, and when they
confirm delivery the full price lands in your wallet. As the shopper you only
watch; paying and confirming are the buyer's.

### See the order

**GET** `{{baseUrl}}/me/conversations/{{conversationId}}` → `conversation.order`
is `null` until the buyer pays, then:

```json
{
  "id": "…",
  "conversationId": "…",
  "status": "ACTIVE",
  "priceAmount": 5000000,
  "currency": "NGN",
  "paymentType": "THREE_INSTALMENTS",
  "heldAmount": 1666666,
  "paidAmount": 1666666,
  "leftAmount": 3333334,
  "payments": [
    { "position": 1, "amount": 1666666, "dueOn": "2026-12-29", "paidAt": "2026-12-29T10:00:00.000Z" },
    { "position": 2, "amount": 1666666, "dueOn": "2027-01-05", "paidAt": null },
    { "position": 3, "amount": 1666668, "dueOn": "2027-01-12", "paidAt": null }
  ],
  "completedAt": null,
  "createdAt": "2026-12-29T10:00:00.000Z"
}
```

Amounts are in kobo (`5000000` is ₦50,000). `heldAmount` is what Shoppa holds
for you until the buyer confirms. Copy `id` into the `orderId` variable; then
**GET** `{{baseUrl}}/me/orders/{{orderId}}` gives `{ "order": … }` in the same
shape, to the buyer and to you only.

`conversation.offer.status` tells you where you stand: `PENDING` (not paid yet),
`IN_PROGRESS` (paid, go shopping), `DECLINED` (the buyer paid someone else; the
chat is read-only) or `COMPLETED`.

### See your wallet

**GET** `{{baseUrl}}/me/wallet` with `{{shopperToken}}`:

```json
{
  "wallet": {
    "balanceAmount": 5000000,
    "currency": "NGN",
    "maxBalanceAmount": 1000000000,
    "account": { "bankName": "Shoppa Demo", "number": "9912345678" }
  }
}
```

The account number is made up (a fictional bank) and only ever shown to its
owner. Your wallet is made the first time you open it or get paid.

**GET** `{{baseUrl}}/me/wallet/transactions?page=1&limit=20` lists your history,
newest first. After the buyer confirms there's one row:

```json
{
  "kind": "PAYOUT",
  "title": "Grocery (food stuffs) · payout",
  "amount": 5000000,
  "balanceAfter": 5000000,
  "orderId": "…"
}
```

The payout is always the full offer price, in one row, however many payments
the buyer made.

## 9. Updating a profile

Works for any signed-in account, buyer or shopper.

**PATCH** `{{baseUrl}}/users/me` with `{{shopperToken}}`, Body → **form-data**.
Send only what changes; each field is optional:

| Key         | Value                                                |
| ----------- | ---------------------------------------------------- |
| `firstName` | text, 1 to 50 characters                             |
| `lastName`  | text, 1 to 50 characters                             |
| `email`     | an email no other account has                        |
| `avatar`    | a **file** field (PNG or JPEG, up to 5 MB), optional |

The **200** answer is `{ "user": { … } }` with the saved details. The phone
number can't be changed: it's ignored if sent.

When it's refused:

| Status | Message                                    | Why                            |
| ------ | ------------------------------------------ | ------------------------------ |
| 400    | Change something to save.                  | Nothing was sent               |
| 400    | Choose a PNG or JPEG image.                | The file isn't PNG or JPEG     |
| 409    | This email address already has an account. | Another account has that email |

## 10. Resetting a password

Signed in, in three requests. The code is the fixed `OTP_CODE` from `.env`
(no SMS is sent).

1. **POST** `{{baseUrl}}/me/password/code` with `{{shopperToken}}`, no body →
   `{ "expiresInSeconds": 30 }`.
2. **POST** `{{baseUrl}}/me/password/verify` with `{{shopperToken}}` and
   `{ "code": "<OTP_CODE>" }` → copy `resetToken` (it lasts 30 minutes and
   works once).
3. **POST** `{{baseUrl}}/me/password` with `{{shopperToken}}`:

   ```json
   {
     "resetToken": "<from step 2>",
     "password": "<at least 8 characters, an uppercase letter and a number>"
   }
   ```

   The **200** answer is a new `{ "accessToken", "refreshToken" }`: save the
   access token as `shopperToken`. Every other session of that account is
   signed out: its refresh tokens stop working, and its access tokens within
   the hour. Log in with the new password from then on.

When it's refused:

| Status | Message                                    | Why                                                         |
| ------ | ------------------------------------------ | ----------------------------------------------------------- |
| 401    | Incorrect code.                            | Wrong code in step 2                                        |
| 400    | Enter the 6-digit code.                    | The code isn't 6 digits                                     |
| 401    | Your code has expired. Request a new one.  | The pass is over 30 minutes old, used, or another account's |
| 400    | Your password needs at least 8 characters. | The password breaks a rule (each rule has its own message)  |

## Making a new shopper

Sign-up takes three requests. The verification code is the fixed `OTP_CODE`
from `.env` (no SMS is sent).

1. **POST** `{{baseUrl}}/auth/otp/request` with `{ "phone": "08031234604" }`
2. **POST** `{{baseUrl}}/auth/otp/verify` with `{ "phone": "08031234604", "code": "<OTP_CODE>" }`
   → copy `signupToken` from the answer.
3. **POST** `{{baseUrl}}/auth/register` with Body → **form-data** (text fields):

   | Key           | Value                                                   |
   | ------------- | ------------------------------------------------------- |
   | `signupToken` | the token from step 2                                   |
   | `firstName`   | Halima                                                  |
   | `lastName`    | Yusuf                                                   |
   | `email`       | halima.shopper@example.com                              |
   | `password`    | at least 8 characters, an uppercase letter and a number |
   | `goal`        | `EARN`                                                  |

   Optional: an `avatar` **file** field (PNG or JPEG, up to 5 MB).

The **201** answer logs the shopper in (`accessToken`, `refreshToken`, `user`).
The phone and email must not already have an account.
