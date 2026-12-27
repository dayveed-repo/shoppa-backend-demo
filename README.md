# Shoppa API

Backend for Shoppa: a buyer posts a shopping list with a budget, agrees a price with a shopper in chat, and pays from their wallet.

Built with NestJS 12 (ESM) and TypeScript. Tests run on Vitest. The mobile app lives in `livelabs-mobile-demo`.

> Demo project for an interview.

## Setup

```bash
npm install
cp .env.example .env
npm run start:dev      # http://localhost:3000/health
```

## Scripts

| Task | Command |
| --- | --- |
| Dev server | `npm run start:dev` |
| Build | `npm run build` |
| Lint | `npm run lint` |
| Format | `npm run format` |
| Unit tests | `npm run test` |
| End-to-end tests | `npm run test:e2e` |
| Coverage | `npm run test:cov` |

How we work (conventions, feature plans, git flow) is in [AGENTS.md](AGENTS.md). Feature plans and their history are in [`prompts/`](prompts/).
