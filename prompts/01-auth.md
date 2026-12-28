# 01. Authentication

Status: built (awaiting your commit of steps 8 and 9)
Branch: feature/auth
Date: 2026-12-27

## Goal

A buyer can create an account (phone number, a fixed verification code, profile details, an optional photo) and log in with phone number and password. The mobile app gets short-lived access tokens and rotating refresh tokens, so later features can trust who is calling.

## Context

- Builds on the Prisma 7 setup (`src/prisma/`, `prisma/schema.prisma`, no models yet) and the health module.
- Mobile plan for the same feature: `livelabs-mobile-demo/prompts/02-auth.md`. The flow follows the Figma "Create Account" section: phone number, OTP sheet, Create a Profile, main goal, Welcome. Log in is not in Figma; its mockup is at https://claude.ai/artifact/EMmb85L4D6KofPSJH35adR.
- Read: `AGENTS.md`, the `nestjs-auth`, `nestjs-feature`, `nestjs-data` skills. The `nestjs-auth` skill recommends `@nestjs/authentication`; the user chose `@nestjs/jwt` instead (see Decisions).

## Decisions

User's answers (2026-12-27):

- Fields captured: first name, last name, email, phone, password (stored as a one-way hash, see below), profile image.
- Main goal is stored but locked to "buy" for now.
- Verification code is a fixed value from env (`OTP_CODE`); no SMS service.
- Phone checked against the country code with a library, no API: `libphonenumber-js`.
- Email and phone are each unique to one account.
- All text fields are trimmed; email is lowercased when saving and when looking up.
- Profile image is uploaded to Cloudinary by the backend; only PNG and JPEG (`.png`, `.jpg`, `.jpeg`) are accepted. The image is **optional**.
- Password: at least 8 characters, at least 1 uppercase letter, at least 1 number.
- Log in with phone number and password.
- Validation: Nest's built-in `StandardSchemaValidationPipe` with Zod schemas.
- Tokens: keep it simple with `@nestjs/jwt`; only the routes we need; include refresh tokens.
- Rate limiting: `@nestjs/throttler`.
- End-to-end tests (Supertest) for sign-up and log in, against a separate test database.

Answered one by one (2026-12-28):

- **Password storage:** "encrypted password" is done as a one-way hash with `argon2` (argon2id, the library's defaults). Nothing can decrypt it, which is the safe standard. It's a native module with prebuilt binaries; if npm holds its install script, run `npm approve-scripts argon2`.
- **Country:** Nigeria only (+234), as in the design. Numbers are stored in E.164 (`+2348031234567`), so other countries can be added later.
- **Order of checks:** the phone number is checked for an existing account when the code is requested, so a taken number fails on the first screen, not at the end.
- **Sign-up token:** verifying the code returns a short-lived (30 min) "sign-up token" proving the phone was verified. Registration needs it, so nobody can register a number they haven't verified.
- **Tokens:** access token 1 hour (JWT); refresh token 30 days, a random 256-bit string (not a JWT, so no refresh secret), stored as a SHA-256 hash, rotated on every refresh (the old one stops working), deleted on log out.
- **Rate limits:** code requests and log in: 5 per minute per IP; everything else 60 per minute.
- **Image size:** 5 MB maximum; Cloudinary resizes to 512 × 512 and stores it in a `shoppa/avatars` folder.
- **Same answer for unknown phone and wrong password:** "Phone number or password is incorrect", so the API doesn't reveal who has an account.

## Scope

- In: the routes below, `User` and `RefreshToken` models plus migration (written, not applied), Cloudinary upload, JWT guard, rate limiting, unit tests, Supertest e2e for sign-up and log in.
- Out (for later): real SMS, forgot or change password, Apple and Google sign-in, the "Earn money" (shopper) goal, editing the profile, email verification.

## API and data

All bodies validated with Zod; all strings trimmed. Errors use Nest's standard shape (`{ statusCode, message, error }`), which the mobile `getErrorMessage` already reads.

| Method and path | Auth | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `POST /auth/otp/request` | public, 5/min | `{ phone }` | `{ expiresInSeconds: 30 }` (resend timer) | 400 invalid number, 409 number already has an account, 429 |
| `POST /auth/otp/verify` | public, 5/min | `{ phone, code }` | `{ signupToken }` | 400 invalid number, 401 incorrect code, 409 taken, 429 |
| `POST /auth/register` | sign-up token | multipart: `signupToken`, `firstName`, `lastName`, `email`, `password`, `goal` (`BUY` only), `avatar` (optional file) | `{ user, accessToken, refreshToken }` | 400 validation or bad file type, 401 bad or expired sign-up token, 409 email or phone taken, 413 file too large |
| `POST /auth/login` | public, 5/min | `{ phone, password }` | `{ user, accessToken, refreshToken }` | 400, 401 "Phone number or password is incorrect", 429 |
| `POST /auth/refresh` | public | `{ refreshToken }` | `{ accessToken, refreshToken }` (new pair) | 401 |
| `POST /auth/logout` | access token | `{ refreshToken }` | 204 | 401 |
| `GET /users/me` | access token | none | `{ user }` | 401 |

`user` in responses: `{ id, firstName, lastName, email, phone, avatarUrl, goal, createdAt }`. Never the hash.

Schema (`prisma/schema.prisma`):

```prisma
enum UserGoal {
  BUY
  EARN
  @@map("user_goal")
}

model User {
  id            String         @id @default(uuid()) @db.Uuid
  firstName     String         @map("first_name")
  lastName      String         @map("last_name")
  email         String         @unique
  phone         String         @unique // E.164
  passwordHash  String         @map("password_hash")
  avatarUrl     String?        @map("avatar_url")
  goal          UserGoal       @default(BUY)
  createdAt     DateTime       @default(now()) @map("created_at") @db.Timestamptz
  updatedAt     DateTime       @updatedAt @map("updated_at") @db.Timestamptz
  refreshTokens RefreshToken[]
  @@map("users")
}

model RefreshToken {
  id        String   @id @default(uuid()) @db.Uuid
  userId    String   @map("user_id") @db.Uuid
  tokenHash String   @unique @map("token_hash")
  expiresAt DateTime @map("expires_at") @db.Timestamptz
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId])
  @@map("refresh_tokens")
}
```

New env values (added to `.env.example`, never committed with values): `JWT_ACCESS_SECRET`, `JWT_SIGNUP_SECRET` (each 32+ characters), `OTP_CODE` (6 digits, e.g. `123456`), `CLOUDINARY_URL` (from the Cloudinary dashboard). The app refuses to start if any is missing or too short.

Mobile must pick up: every route above, the `user` shape, the error messages, `expiresInSeconds` for the resend timer.

## Steps

Each step is one commit. Stop after each and wait for the user to commit.

1. **Config and validation.** Install `zod`, `@nestjs/jwt`, `@nestjs/throttler`, `libphonenumber-js`, `cloudinary`, `argon2`, dev `@types/multer`. Zod env schema read by `ConfigModule`; global `StandardSchemaValidationPipe`; a filter mapping Prisma P2002 to 409 and P2025 to 404; global throttler. Tests: env schema, error filter. Commit: `chore(auth): add config validation, Zod pipe and rate limiting`
2. **Data model.** `User`, `RefreshToken`, `UserGoal` in the schema; migration created with `db:migrate:create` (not applied). Commit: `feat(db): add users and refresh tokens`
3. **Shared rules.** `src/common/phone.ts` (parse to E.164 for NG, reject invalid), Zod field schemas (trimmed names, lowercased email, password rule with clear messages), `PasswordService` (argon2 hash and verify). Tests for every rule, including edge cases (`0803…` and `+234803…` give the same number, `" Ada@Mail.COM "` becomes `ada@mail.com`, `password1` fails for no uppercase). Commit: `feat(auth): add phone, field and password rules`
4. **Verification code.** `AuthModule` with `POST /auth/otp/request` and `/auth/otp/verify`; sign-up token signed with its own secret and purpose. Tests: right and wrong code, taken number, sign-up token contents. Commit: `feat(auth): add phone verification with fixed code`
5. **Image upload.** `UploadsModule` with a `CloudinaryService` (upload stream, folder, resize); file pipe accepting only PNG and JPEG by file contents (not just the extension), 5 MB. Tests with Cloudinary mocked: accepted, wrong type, too large. Commit: `feat(uploads): upload profile images to Cloudinary`
6. **Register.** `POST /auth/register`: checks sign-up token, uploads the image if sent, creates the user, issues tokens. Phone or email taken gives 409 with a message naming which. Tests. Commit: `feat(auth): register users`
7. **Log in, tokens and me.** `TokenService` (access and refresh; refresh stored hashed, rotated), `JwtAuthGuard` plus `@CurrentUser()`, `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `UsersModule` with `GET /users/me`. Tests: log in with `0803…` or `+234…`, wrong password and unknown phone give the same 401, refresh rotates and the old token fails, logout revokes. Commit: `feat(auth): add login, token refresh and current user`
8. **End-to-end.** Supertest: full sign-up (request code, verify, register with an image, Cloudinary mocked) then log in, refresh and `/users/me`; plus duplicate phone and email. Runs against the throwaway database (`THROW_AWAY_DB` in `.env`), schema `public`: the run applies the migrations, empties the tables between tests, and when it ends drops the tables, the `user_goal` enum and `_prisma_migrations`. It never creates or drops a schema. Commit: `test(auth): add sign-up and login end-to-end tests`
9. **Docs.** AGENTS.md: auth rules (guard on by default, `@Public()`-style opt-out, never return the hash), the e2e flow list. Commit: `docs(auth): record auth rules`

## Tests

- Unit: phone parsing, field and password rules, password hashing, OTP check, sign-up token, file validation, register (taken phone and email), login (same 401 for both failures), refresh rotation, logout. Spec files next to each service.
- End-to-end (agreed critical): sign-up and log in, as in step 8.

## Verification

- `npm run lint`, `npm run test`, `npm run build` pass after each step.
- `npm run test:e2e` passes against the throwaway database (approved 2026-12-28), leaving it as it found it.
- Manual: with the dev database migrated (your call), `curl` through sign-up and log in; check the user row has a hash, a lowercased email and an E.164 phone.

## Result

Filled in at close-out.

Notes so far:

- 2026-12-28: the user applied the step 2 migration to the dev database (`DATABASE_URL`). The step 2 migration was replayed on the throwaway database from empty: applied cleanly, no drift from `schema.prisma`. The user then switched `THROW_AWAY_DB` to the `shoppa-user` login, which can write to `public`; tests use `public` and must not create schemas (user, 2026-12-28).
- Steps 5 to 7 (2026-12-28), differences from the plan:
  - Refresh tokens are random strings, not JWTs, so `JWT_REFRESH_SECRET` was dropped. Refresh deletes and reads the old token in one statement instead of a transaction: an interactive transaction timed out on a cold Neon database during a live check.
  - `TokenService` came in with register (step 6), since register signs the user in. Steps 6 and 7 share `auth.service.ts`, `auth.controller.ts` and `auth.module.ts`, so they are one commit.
  - The access-token guard is global: every route needs `Authorization: Bearer` unless marked `@Public()` (health, code, register, login, refresh).
  - Unit tests get fixed config from `test/setup-env.ts`, never the developer's `.env`. The HTTP tests use an in-memory database stand-in (`test/support/fake-prisma.ts`) and a mocked Cloudinary.
  - Live run on the throwaway database: sign-up, taken number and email, wrong password, log in, `/users/me`, refresh, reuse of an old refresh token, log out all answered as planned; the stored row had a lowercased email, E.164 phone and argon2id hash. Tables dropped afterwards.
  - Step 8 (2026-12-28): `npm run test:e2e` migrates the throwaway database, runs 7 tests (sign-up with and without a photo, taken phone, taken email in another case, same 401 for wrong password and unknown phone, refresh rotation, log out, cascade delete) and drops what it made. Ran twice; the database was empty before and after each run. The runner tolerates stray quotes around `THROW_AWAY_DB` (the local `.env` had an unclosed `"`). The rate limit is switched off in e2e (flows exceed 5 calls a minute); the HTTP unit tests cover it.
  - Step 9: AGENTS.md has an Auth section, the validation choice (Zod), the e2e rules and the agreed critical flows.
  - During an earlier boot check, one refresh request reached the dev database (`DATABASE_URL`) and timed out before any query ran; nothing was read or written. Live checks now run only against the throwaway database.
