# Making an offer from Postman

Shoppers don't have screens in the app yet, so offers are made through the API.
This guide walks through it in Postman: log in as a buyer to find a post, log in
as a shopper, make the offer, then check it as the buyer. The offer then shows
on the post in the app (My posts → the post → Offers).

## Before you start

- **Backend running:** `npm run start:dev`. It listens on `PORT` from `.env` (3000 by default).
- **Database up to date:** the offers tables come from the migration
  `20261228190000_add_offers_and_conversations`. Until it's applied to the
  database in `DATABASE_URL`, making an offer fails with a 500.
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

| Variable       | Initial value           |
| -------------- | ----------------------- |
| `baseUrl`      | `http://localhost:3000` |
| `buyerToken`   | _(leave empty)_         |
| `shopperToken` | _(leave empty)_         |
| `postId`       | _(leave empty)_         |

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

The offer, its conversation and the first message are saved together.

**When it's refused**

| Status | Message                                                               | Why                                                  |
| ------ | --------------------------------------------------------------------- | ---------------------------------------------------- |
| 400    | e.g. "Enter a price of at least ₦1.", "Write a message to the buyer." | A field is wrong; `fields` names it.                 |
| 401    |                                                                       | No token, or it expired (see step 7).                |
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
