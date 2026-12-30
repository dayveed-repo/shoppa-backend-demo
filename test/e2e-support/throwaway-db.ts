import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

/**
 * The throwaway Postgres the e2e tests run against (`THROW_AWAY_DB`, from
 * the environment, e.g. a CI secret, or from `.env`). Rules (AGENTS.md):
 * work in schema `public`, never create or drop a schema, start from no
 * Shoppa tables and leave none behind, never touch `DATABASE_URL`.
 */

const ROOT = join(import.meta.dirname, '..', '..');

/** Everything the Shoppa migrations create, dropped in this order. */
const OWNED_TABLES = [
  'addresses',
  'money_requests',
  'wallet_transactions',
  'wallets',
  'order_payments',
  'orders',
  'message_images',
  'messages',
  'conversations',
  'offers',
  'post_instalments',
  'post_items',
  'posts',
  'refresh_tokens',
  'users',
  '_prisma_migrations',
];
const OWNED_TYPES = [
  'money_action',
  'order_status',
  'wallet_transaction_kind',
  'offer_status',
  'payment_type',
  'post_status',
  'user_goal',
];

function fileEnv(): Record<string, string> {
  const path = join(ROOT, '.env');
  return existsSync(path) ? dotenv.parse(readFileSync(path)) : {};
}

/** Strips stray quotes left around a value (e.g. an unclosed `"`). */
const unquote = (value?: string) =>
  value?.trim().replace(/^['"]+|['"]+$/g, '') || undefined;

/** host + database, to compare two URLs without looking at credentials. */
function target(url: string): string {
  const parsed = new URL(url);
  return `${parsed.hostname.replace('-pooler.', '.')}${parsed.pathname}`;
}

/** The throwaway URL, after checking it isn't the dev database. */
export function throwawayUrl(): string {
  const env = fileEnv();
  const url = unquote(process.env.THROW_AWAY_DB ?? env.THROW_AWAY_DB);
  if (!url) {
    throw new Error(
      'THROW_AWAY_DB is not set. End-to-end tests need the throwaway database (see .env.example).',
    );
  }
  const dev = unquote(process.env.DATABASE_URL_DEV ?? env.DATABASE_URL);
  if (dev && target(dev) === target(url)) {
    throw new Error(
      'THROW_AWAY_DB points at the same database as DATABASE_URL. Refusing to run.',
    );
  }
  return url;
}

/** Neon's pooler can't run migrations; use the direct host for those. */
const directUrl = (url: string) => url.replace('-pooler.', '.');

async function withClient<T>(
  url: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: directUrl(url) });
  // A dropped connection then fails the query instead of crashing the run.
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function publicTables(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(
    "select table_name as name from information_schema.tables where table_schema = 'public'",
  );
  return rows.map((row) => row.name);
}

async function dropOwned(client: pg.Client): Promise<void> {
  await client.query(
    `drop table if exists ${OWNED_TABLES.map((t) => `"${t}"`).join(', ')}`,
  );
  await client.query(
    `drop type if exists ${OWNED_TYPES.map((t) => `"${t}"`).join(', ')}`,
  );
}

/**
 * Before the run: refuses if `public` holds tables that aren't Shoppa's
 * (someone else is using it), clears Shoppa tables a crashed run left, then
 * applies every migration, so the run also proves the migrations work.
 */
export async function prepareThrowawayDb(url: string): Promise<void> {
  await withClient(url, async (client) => {
    const foreign = (await publicTables(client)).filter(
      (t) => !OWNED_TABLES.includes(t),
    );
    if (foreign.length) {
      throw new Error(
        `The throwaway database has tables this project didn't create (${foreign.join(', ')}). Refusing to run.`,
      );
    }
    await dropOwned(client);
  });

  const prismaCli = createRequire(join(ROOT, 'package.json')).resolve(
    'prisma/build/index.js',
  );
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: directUrl(url) },
    stdio: 'pipe',
  });
}

const isConnectionDrop = (error: unknown) =>
  error instanceof Error &&
  /ECONNRESET|ETIMEDOUT|Connection terminated/i.test(
    `${(error as { code?: string }).code ?? ''} ${error.message}`,
  );

/**
 * After the run: drops what the migrations made and checks nothing is left.
 * Tries once more on a fresh connection if Neon drops the first one.
 */
export async function cleanThrowawayDb(url: string): Promise<void> {
  try {
    await dropAndCheck(url);
  } catch (error) {
    if (!isConnectionDrop(error)) throw error;
    await dropAndCheck(url);
  }
}

async function dropAndCheck(url: string): Promise<void> {
  await withClient(url, async (client) => {
    await dropOwned(client);
    const left = await publicTables(client);
    if (left.length) {
      throw new Error(
        `Tables left in the throwaway database after cleanup: ${left.join(', ')}`,
      );
    }
  });
}
