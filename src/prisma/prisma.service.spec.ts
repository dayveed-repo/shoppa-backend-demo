import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { PrismaService, TRANSACTION_OPTIONS } from './prisma.service.js';

describe('PrismaService', () => {
  it('gives transactions time to reach a sleeping or distant database', () => {
    const prisma = new PrismaService(
      new ConfigService({
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/none',
      }),
    );
    // Prisma keeps the client options here; nothing connects until a query runs.
    const options = (
      prisma as unknown as { _engineConfig: { transactionOptions: unknown } }
    )._engineConfig;
    expect(options.transactionOptions).toEqual(TRANSACTION_OPTIONS);
    expect(TRANSACTION_OPTIONS.maxWait).toBeGreaterThan(2_000);
  });
});
