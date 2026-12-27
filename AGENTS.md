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
| End-to-end tests | `npm run test:e2e` |
| Coverage | `npm run test:cov` |
| Regenerate Prisma client | `npm run db:generate` (also runs on install and before build) |
| Write a migration (not applied) | `npm run db:migrate:create -- --name <name>` |
| Apply migrations | `npm run db:migrate:deploy` (**only when the user says so**) |
| Browse data | `npm run db:studio` |

## NestJS

Nest 12 is likely newer than what you remember. Don't write Nest APIs from memory: load the matching skill in `.claude/skills/` (`nestjs`, `nestjs-feature`, `nestjs-data`, `nestjs-auth`, `nestjs-testing`, `nestjs-production`) and read the docs page it links. https://docs.nestjs.com/llms.txt indexes the docs.

Nest has first-party packages for most backend needs. Check them before adding another library or writing your own: config (`@nestjs/config`), auth (`@nestjs/authentication`, `@nestjs/authorization`), OpenAPI (`@nestjs/swagger`), WebSockets for chat (`@nestjs/websockets`), rate limiting (`@nestjs/throttler`), idempotency keys for payments (`@nestjs/idempotency`), health (`@nestjs/terminus`), events (`@nestjs/event-emitter`), queues (`@nestjs/bullmq`).

Validation: Zod or another Standard Schema library with `@Body({ schema })` (`StandardSchemaValidationPipe`), or class-validator through `ValidationPipe` with `whitelist: true`. Pick one in the first feature that takes input and record it here.

## Database

PostgreSQL with Prisma ORM **7** (`prisma@7`, `@prisma/client@7`, `@prisma/adapter-pg`). Prisma 8 is a different API: don't upgrade or follow Prisma 8 docs. Read the v7 docs (https://www.prisma.io/docs/v7) and the Nest guide (https://docs.nestjs.com/data/prisma.md), plus the rules in the `nestjs-data` skill.

- Schema: `prisma/schema.prisma`. CLI config: `prisma7.config.ts` (reads `DATABASE_URL` from `.env`). Migrations: `prisma/migrations/`.
- The generated client is in `src/generated/prisma/` (gitignored, never edited). Import from `../generated/prisma/client.js`.
- `PrismaService` (`src/prisma/`) is the one client. Feature modules import `PrismaModule` and inject it; never `new PrismaClient()`.
- Every model change ships with a migration file written by `db:migrate:create`, in the same commit as the schema change. Never apply migrations, `db push` or reset any database unless the user says so in that conversation.
- Models: singular PascalCase (`ShoppingList`), fields camelCase, tables mapped to snake_case plural with `@@map`. IDs are `String @id @default(uuid())`. Every model has `createdAt` and `updatedAt`.
- Money columns are `Int` in minor units (or `BigInt` if a total can pass 2^53). Never `Float` or `Decimal` for money.
- Timestamps are UTC (`@db.Timestamptz`).
- Scope by owner in the `where` clause (`{ id, buyerId: user.id }`), not after loading.
- Wallet and payment writes run in `prisma.$transaction`, never awaiting an outside HTTP call inside one.
- Map unique violations (`P2002`) to 409 and not-found (`P2025`) to 404 instead of checking first.
- Never return Prisma models directly: map to a response type.

## Structure

Group code by feature, not by file type.

```
src/
  main.ts              # bootstrap and global setup
  app.module.ts        # composes feature and infrastructure modules only
  common/              # guards, pipes, filters, interceptors (small, focused files)
  config/              # environment config and validation
  generated/prisma/    # generated Prisma client (gitignored)
  prisma/              # PrismaModule + PrismaService
  health/              # GET /health
  <feature>/
    <feature>.module.ts
    <feature>.controller.ts
    <feature>.service.ts
    <feature>.service.spec.ts
    dto/ or <feature>.schemas.ts
test/                  # end-to-end tests (*.e2e-spec.ts)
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

## Testing

- Unit tests sit beside the code as `*.spec.ts` and mock external dependencies, `PrismaService` included (override it in `Test.createTestingModule`). Write them for every critical or important rule as it is built (wallet balance, payment, offer acceptance, permissions), and run them before the step is called done.
- End-to-end tests live in `test/` and run the real app with Supertest against a separate test database (its own `DATABASE_URL`), never the dev database. Write them only for the critical flows agreed with the user, listed here once agreed:
  - _None agreed yet._
- Add or update tests for every behaviour change. Never mark a check passed without running it.

## Security

- Never commit `.env` or secrets. Keep `.env.example` current (names, no values).
- Protect non-public routes with guards. Check ownership in the service (a buyer only sees their own lists and wallet).
- Never log passwords, tokens, wallet details or personal data.

## Git and commits

The user makes every commit and creates every branch. Never run `git add`, `git commit`, `git push`, `git switch -c` or any other command that changes git history or branches.

- Each major feature gets its own branch from the default branch (`master`), named `feature/<short-kebab-name>`; fixes use `fix/<name>`, chores `chore/<name>`. Propose the name in the plan.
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
