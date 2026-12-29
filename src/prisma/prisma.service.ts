import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * How long a transaction may wait for a connection, and run. Prisma's defaults
 * (2 s and 5 s) are too short for a Neon database far away or waking from
 * sleep: the first request after a quiet spell failed with P2028 "Unable to
 * start a transaction in the given time".
 */
export const TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 15_000,
} as const;

/**
 * The app's one Prisma client (one connection pool). Inject it into services or
 * repositories; never create another `PrismaClient`.
 * Connections open lazily on the first query and close on shutdown.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService) {
    const adapter = new PrismaPg({
      connectionString: config.getOrThrow<string>('DATABASE_URL'),
    });
    super({ adapter, transactionOptions: TRANSACTION_OPTIONS });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
