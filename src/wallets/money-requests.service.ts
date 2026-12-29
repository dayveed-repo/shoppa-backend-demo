import { createHash } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { MoneyAction } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SEND_REQUEST_AGAIN } from './wallets.schemas.js';

/** A money request's result: `created` is false when it was a repeat. */
export interface MoneyResult<T> {
  result: T;
  created: boolean;
}

/** The database client inside a money transaction. */
export type MoneyTx = Prisma.TransactionClient;

/** SHA-256 of the action and what was asked, keys sorted, so order can't matter. */
export function fingerprintOf(
  action: MoneyAction,
  request: Record<string, unknown>,
): string {
  const sorted = Object.keys(request)
    .sort()
    .map((key) => [key, request[key]]);
  return createHash('sha256')
    .update(JSON.stringify([action, sorted]))
    .digest('hex');
}

/**
 * Makes every money request count once (prompts/06-wallet-payments.md).
 *
 * The app sends a `clientId` it made once for the action and reuses on retry.
 * The work and a `money_requests` row with its result are saved in one
 * transaction, so either both exist or neither does:
 * - the same `clientId` and request again returns the stored result;
 * - the same `clientId` with a different request is 409 "Send the request again.";
 * - a request that fails (not enough money, say) saves nothing, so a retry
 *   can still go through once the buyer tops up;
 * - two copies at the same moment: the database keeps `(user_id, client_id)`
 *   unique, so the second rolls back whole (its money moves too) and returns
 *   the first one's result.
 */
@Injectable()
export class MoneyRequestsService {
  constructor(private readonly prisma: PrismaService) {}

  async once<T extends object>(
    userId: string,
    clientId: string,
    action: MoneyAction,
    request: Record<string, unknown>,
    work: (tx: MoneyTx) => Promise<T>,
  ): Promise<MoneyResult<T>> {
    const fingerprint = fingerprintOf(action, request);
    const earlier = await this.stored<T>(userId, clientId, fingerprint);
    if (earlier) return { result: earlier, created: false };

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const done = await work(tx);
        await tx.moneyRequest.create({
          data: {
            userId,
            clientId,
            action,
            fingerprint,
            result: done as Prisma.InputJsonObject,
          },
        });
        return done;
      });
      return { result, created: true };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const saved = await this.stored<T>(userId, clientId, fingerprint);
        if (saved) return { result: saved, created: false };
      }
      throw error;
    }
  }

  private async stored<T>(
    userId: string,
    clientId: string,
    fingerprint: string,
  ): Promise<T | null> {
    const row = await this.prisma.moneyRequest.findUnique({
      where: { userId_clientId: { userId, clientId } },
      select: { fingerprint: true, result: true },
    });
    if (!row) return null;
    if (row.fingerprint !== fingerprint) {
      throw new ConflictException(SEND_REQUEST_AGAIN);
    }
    return row.result as T;
  }
}
