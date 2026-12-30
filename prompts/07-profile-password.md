# 07. Profile and forgot password

Status: done
Branch: feature/profile-password
Date: 2026-12-30

## Goal

A signed-in user can update their first name, last name, email and photo, and can set a new password after confirming a 6-digit code sent to their own phone. Changing the password signs out their other phones.

## Context

- Builds on `01-auth.md`: `AuthService` (fixed `OTP_CODE`, `INCORRECT_CODE_MESSAGE`), `SignupTokenService` (a JWT with its own secret and audience), `PasswordService` (argon2), `TokenService` (`issue`, refresh rows), the shared field rules in `src/common/fields.ts`, `createAvatarFilePipe` and `CloudinaryService.uploadAvatar`, and the 409 `fields` shape for a taken email.
- `GET /users/me` lives in `src/users/`. `UserResponse` never includes the password hash.
- Mobile plan: `livelabs-mobile-demo/prompts/09-profile-password.md`.
- Figma "Account" (node 2947:11762) has the rows; there are no Profile or new-password designs (the app reuses its sign-up layout).
- Skills: `nestjs-feature`.

## Decisions

User's answers (2026-12-30):

1. **Saving the profile:** `PATCH /users/me`, one multipart request: `firstName`, `lastName`, `email`, optional `avatar` file. Same rules as sign-up (trimmed, email lowercased, PNG or JPEG up to 5 MB). The photo uploads only after the other fields pass and the email is free. The phone can't be changed.
2. **Email change:** saved straight away, no verification email. A taken email is 409 with `fields.email`.
3. **Photo:** change only, no remove.
4. **Forgot password routes:** signed-in, under `/me`: request a code, verify it, set the new password. The code goes to the user's own phone (the fixed `OTP_CODE`).
5. **Reset pass:** lasts 30 minutes and can be used once.
6. **After the change:** every refresh token of the user is deleted and this phone gets a fresh pair, so other phones are signed out (their access tokens run out within the hour).
7. **Same password as before:** allowed.
8. **Confirm password:** checked by the app only; the API takes `password`.
9. **Rate limits:** the general 60 a minute only.
10. **End-to-end tests:** none; unit and HTTP tests only.

Defaults:

- **One use** without a new table: a `password_changed_at` column on `users`. The pass carries its issue time; a pass issued before the last change is refused. Migration written, not applied.
- **Pass:** a JWT signed with the existing `JWT_ACCESS_SECRET` (user's choice, 2026-12-30: no new env var), audience `shoppa:password-reset`, subject the user id. The audience keeps the two apart: access tokens are already checked for `ACCESS_AUDIENCE`, so a reset pass is refused as an access token, and the reset check requires its own audience, so an access token is refused as a pass. A pass for another user, an expired one, or an access or sign-up token is refused with 401 "Your code has expired. Request a new one."
- **Partial update:** every field is optional; at least one field or the photo must be sent ("Change something to save."). An unchanged email belongs to the user, so it isn't "taken".

## Scope

- In: profile update with photo; request, verify and use a password-reset code while signed in; sign out other phones; unit and HTTP tests; AGENTS.md and Postman notes.
- Out (for later): change password with the current password, forgot password from Log in (signed out), email verification, removing the photo, a real SMS service.

## API and data

- `PATCH /users/me` (access token, multipart). Fields optional: `firstName`, `lastName` (1 to 50, trimmed), `email` (lowercased), `avatar` file. 200 `{ user }`. 400 field errors, "Change something to save.", bad file type or size; 409 `{ message, fields: { email } }` "This email address already has an account."
- `POST /me/password/code` (access token, no body). 200 `{ expiresInSeconds: 30 }`. Sends nothing yet (fixed code).
- `POST /me/password/verify` (access token) `{ code }`. 200 `{ resetToken }` (30 minutes). 401 "Incorrect code."; 400 "Enter the 6-digit code."
- `POST /me/password` (access token) `{ resetToken, password }`. Password rules as sign-up. Saves the new hash and `passwordChangedAt`, deletes all the user's refresh tokens, issues a new pair. 200 `{ accessToken, refreshToken }`. 401 "Your code has expired. Request a new one." (expired, used, or not this user's pass); 400 password rules.
- **Schema:** `User.passwordChangedAt DateTime? @map("password_changed_at") @db.Timestamptz`. Migration `prisma/migrations/<timestamp>_password_changed_at/` (one `ALTER TABLE ... ADD COLUMN`), replayed on `THROW_AWAY_DB` only, not applied to the dev database.
- **Env:** none new; the pass uses `JWT_ACCESS_SECRET`.
- **Mobile picks up:** the new routes; after `POST /me/password` it must save the returned token pair.

## Steps

Each step is one commit. Stop after each and wait for the user to commit.

1. **Profile update.** Files: `src/users/users.schemas.ts` (update schema reusing `src/common/fields.ts`), `users.service.ts` (`updateMe`: email clash check excluding self, then upload, then update; P2002 as 409), `users.controller.ts` (`PATCH me` with `FileInterceptor('avatar')` and the avatar pipe), `users.module.ts` (Cloudinary). Tests: service (each field, trimming, lowercase, own email not a clash, taken email 409 before any upload, nothing to change 400, photo uploaded and saved) and HTTP (multipart, bad file, signed out 401). Commit: `feat(users): update the profile`
2. **Reset pass and migration.** Files: `prisma/schema.prisma`, the migration, `src/auth/reset-token.service.ts` (issue and verify with `JWT_ACCESS_SECRET` and the `shoppa:password-reset` audience, issued-before-change check). Replay migrations on the throwaway DB. Tests: issue/verify, an access token refused as a pass, a pass refused by the access-token guard, a sign-up token refused, expired, issued before the last change. Commit: `feat(auth): add the password reset pass`
3. **Reset routes.** Files: `src/auth/password-reset.controller.ts` (`/me/password/code`, `/verify`, `/me/password`), service methods (code check shared with sign-up, set password, delete refresh tokens, issue new pair, in one transaction for the update and delete). Tests: service and HTTP (wrong code, used pass, other user's pass, password rules, other refresh tokens refused afterwards, new pair works). Commit: `feat(auth): reset the password while signed in`
4. **Docs.** `AGENTS.md` (profile and reset rules, the reset pass's audience), `docs/postman-offers.md` (update profile, reset password section), this plan's Result. Commit: `docs(auth): record profile and password reset rules`

## Tests

- Unit and HTTP (Vitest, Supertest with the app module and Prisma faked as in earlier features): the cases listed in each step.
- End-to-end: none (agreed).

## Verification

- `npx prettier --check "src/**/*.ts" "test/**/*.ts"`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e` (existing flows still pass).
- Migration replayed on `THROW_AWAY_DB` (public schema), its tables left as found.
- Postman: update the profile with a new photo, request and verify a code, set a new password, log in with it; the old refresh token is refused.

## Result

Built 2026-12-30 on `feature/profile-password`, one commit per step:

1. `96aebb4` feat(users): update the profile. `PATCH /users/me` (multipart, every field optional, email checked before the photo uploads, 409 `fields.email`). 17 service and schema tests, 9 HTTP tests. The 409 builder `taken()` in `auth.service.ts` is now exported and shared.
2. `efffa3e` feat(auth): add the password reset pass. `users.password_changed_at` column and migration `20261230120000_add_password_changed_at` (written, not applied to the dev database). `ResetTokenService`: `JWT_ACCESS_SECRET`, audience `shoppa:password-reset`, issue time in ms, refused if issued before the last change. 12 tests.
3. `b131f20` feat(auth): reset the password while signed in. `/me/password/code`, `/verify`, `POST /me/password`; `AuthService.checkCode` shared with sign-up; hash and change time saved with every refresh token deleted in one array `$transaction`, then a new pair. 5 service tests, 9 HTTP tests (old password refused, both phones' refresh tokens refused, pass used once, another user's pass, a bad password keeps the pass). The two-phones test has a 20 s limit: several argon2 hashes are slow when every suite runs together.
4. docs(auth): this Result, AGENTS.md (profile, reset routes, the pass's audience and one-use rule, testing note), `docs/postman-offers.md` sections 9 and 10.

Checks: Prettier clean, lint clean, 472 unit and HTTP tests pass (twice in a row), build passes, `npm run test:e2e` 20 passed with every migration replayed on `THROW_AWAY_DB` and left empty.

Deviations from the plan:

- None in behaviour. The code rule in `auth.schemas.ts` became one shared `codeSchema` for sign-up and reset.

Still to do:

- Apply `20261230120000_add_password_changed_at` to the dev database (user's call); until then the reset routes fail there.
- A Postman run-through on the dev database once the migration is applied.
- Typechecking with spec files (`tsc --noEmit -p tsconfig.json`) reports one old error in `src/conversations/chat.gateway.spec.ts` (`address` on `App`), not from this feature; build and tests pass.
