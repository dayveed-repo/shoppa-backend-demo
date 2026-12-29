import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SESSION_ENDED_MESSAGE } from '../auth/token.service.js';
import { pageInfo, skipFor, type PagingQuery } from '../common/paging.js';
import { Prisma } from '../generated/prisma/client.js';
import type { WalletTransactionKind } from '../generated/prisma/enums.js';
import { toMinorUnits } from '../posts/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AccountNumberCipher,
  DEMO_BANK_NAME,
  newAccountNumber,
} from './account-number.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from './mock-payment.provider.js';
import {
  MoneyRequestsService,
  type MoneyResult,
  type MoneyTx,
} from './money-requests.service.js';
import {
  toTransactionResponse,
  type WalletResponse,
  type WalletRow,
  type WalletTransactionPage,
  type WalletTransactionResponse,
  type WalletTransactionRow,
} from './wallet.response.js';
import {
  formatNaira,
  MAX_BALANCE_AMOUNT,
  WALLET_LIMITS,
  type TopUpBody,
} from './wallets.schemas.js';

export const NOT_ENOUGH_MESSAGE = 'Not enough in your wallet.';
export const TOP_UP_TITLE = 'Wallet top-up';

/** One history row to write. `amount` is always positive here. */
export interface WalletEntry {
  kind: WalletTransactionKind;
  amount: number;
  title: string;
  orderId?: string;
  orderPaymentId?: string;
}

/** 409 for a debit the balance can't cover, with how much is missing. */
export function notEnough(shortfallAmount: number): ConflictException {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message: NOT_ENOUGH_MESSAGE,
    shortfallAmount,
  });
}

/** 409 for a top-up that would take the wallet past ₦10,000,000. */
export function overCap(balance: number): ConflictException {
  const room = Math.floor((MAX_BALANCE_AMOUNT - balance) / 100);
  const max = formatNaira(WALLET_LIMITS.maxBalance);
  return new ConflictException(
    room < WALLET_LIMITS.topUpMin
      ? `Your wallet is full. It can hold up to ${max}.`
      : `Your wallet can hold up to ${max}. You can add up to ${formatNaira(room)}.`,
  );
}

const WALLET_SELECT = {
  id: true,
  userId: true,
  balance: true,
  currency: true,
  accountNumberEnc: true,
} as const;

const TRANSACTION_SELECT = {
  id: true,
  kind: true,
  title: true,
  amount: true,
  balanceAfter: true,
  orderId: true,
  createdAt: true,
} as const;

/**
 * Wallets and their history (prompts/06-wallet-payments.md). Balances only
 * move through `credit` and `debit`, each one conditional update, so two
 * requests at the same moment can never take a wallet below ₦0 or past the
 * cap. The database's CHECK refuses both as well.
 */
@Injectable()
export class WalletsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: AccountNumberCipher,
    private readonly moneyRequests: MoneyRequestsService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  /**
   * The user's wallet, made on first use with a new demo account number.
   * Call it before a money transaction: a clash inside one would end it.
   */
  async ensure(userId: string): Promise<WalletRow> {
    const found = await this.prisma.wallet.findUnique({
      where: { userId },
      select: WALLET_SELECT,
    });
    if (found) return found;

    for (let attempt = 0; attempt < 5; attempt++) {
      const number = newAccountNumber();
      try {
        return await this.prisma.wallet.create({
          data: {
            userId,
            accountNumberEnc: this.cipher.encrypt(number),
            accountNumberHash: this.cipher.hash(number),
          },
          select: WALLET_SELECT,
        });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
          throw error;
        }
        // The account is gone (the token outlived it): treat as signed out.
        if (error.code === 'P2003') {
          throw new UnauthorizedException(SESSION_ENDED_MESSAGE);
        }
        if (error.code !== 'P2002') throw error;
        // Made at the same moment by another request, or the number is
        // taken: use theirs, or try another number.
        const raced = await this.prisma.wallet.findUnique({
          where: { userId },
          select: WALLET_SELECT,
        });
        if (raced) return raced;
      }
    }
    throw new Error('Could not pick an unused account number.');
  }

  async getMine(userId: string): Promise<WalletResponse> {
    return this.toResponse(await this.ensure(userId));
  }

  /** The caller's history, newest first. */
  async listTransactions(
    userId: string,
    paging: PagingQuery,
  ): Promise<WalletTransactionPage> {
    const wallet = await this.ensure(userId);
    const where = { walletId: wallet.id };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.walletTransaction.count({ where }),
      this.prisma.walletTransaction.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: skipFor(paging),
        take: paging.limit,
        select: TRANSACTION_SELECT,
      }),
    ]);
    return {
      transactions: rows.map(toTransactionResponse),
      ...pageInfo(paging, total),
    };
  }

  /**
   * Adds money through the payment provider. Counted once per `clientId`.
   * The credit is saved first and the charge runs inside the same
   * transaction, so a failed charge leaves no credit behind.
   */
  async topUp(
    userId: string,
    body: TopUpBody,
  ): Promise<
    MoneyResult<{
      transaction: WalletTransactionResponse;
      wallet: WalletResponse;
    }>
  > {
    const amount = toMinorUnits(body.amount);
    const wallet = await this.ensure(userId);
    return this.moneyRequests.once(
      userId,
      body.clientId,
      'TOP_UP',
      { amount },
      async (tx) => {
        const row = await this.credit(tx, wallet.id, {
          kind: 'TOP_UP',
          amount,
          title: TOP_UP_TITLE,
        });
        await this.provider.charge({
          userId,
          amount,
          currency: wallet.currency,
        });
        return {
          transaction: toTransactionResponse(row),
          wallet: await this.read(tx, wallet.id),
        };
      },
    );
  }

  /**
   * Adds `entry.amount`, or 409 if the wallet would pass the cap
   * (`whenFull` words it for someone else's wallet).
   */
  async credit(
    tx: MoneyTx,
    walletId: string,
    entry: WalletEntry,
    whenFull: (balance: number) => HttpException = overCap,
  ): Promise<WalletTransactionRow> {
    const { count } = await tx.wallet.updateMany({
      where: {
        id: walletId,
        balance: { lte: MAX_BALANCE_AMOUNT - entry.amount },
      },
      data: { balance: { increment: entry.amount } },
    });
    const { balance } = await this.balanceOf(tx, walletId);
    if (count === 0) throw whenFull(balance);
    return this.record(tx, walletId, entry, entry.amount, balance);
  }

  /**
   * Takes the entries' total in one update, or 409 with the shortfall if the
   * balance can't cover it (nothing changes). One history row per entry,
   * each with the balance right after it.
   */
  async debit(
    tx: MoneyTx,
    walletId: string,
    entries: WalletEntry[],
  ): Promise<WalletTransactionRow[]> {
    const total = entries.reduce((sum, e) => sum + e.amount, 0);
    const { count } = await tx.wallet.updateMany({
      where: { id: walletId, balance: { gte: total } },
      data: { balance: { decrement: total } },
    });
    const { balance } = await this.balanceOf(tx, walletId);
    if (count === 0) throw notEnough(total - balance);

    let running = balance + total;
    const rows: WalletTransactionRow[] = [];
    for (const entry of entries) {
      running -= entry.amount;
      rows.push(await this.record(tx, walletId, entry, -entry.amount, running));
    }
    return rows;
  }

  /** The wallet as the API returns it, read inside a money transaction. */
  async read(tx: MoneyTx, walletId: string): Promise<WalletResponse> {
    const row = await tx.wallet.findUniqueOrThrow({
      where: { id: walletId },
      select: WALLET_SELECT,
    });
    return this.toResponse(row);
  }

  private toResponse(row: WalletRow): WalletResponse {
    return {
      balanceAmount: row.balance,
      currency: row.currency,
      maxBalanceAmount: MAX_BALANCE_AMOUNT,
      account: {
        bankName: DEMO_BANK_NAME,
        number: this.cipher.decrypt(row.accountNumberEnc),
      },
    };
  }

  private balanceOf(tx: MoneyTx, walletId: string) {
    return tx.wallet.findUniqueOrThrow({
      where: { id: walletId },
      select: { balance: true },
    });
  }

  private record(
    tx: MoneyTx,
    walletId: string,
    entry: WalletEntry,
    signedAmount: number,
    balanceAfter: number,
  ): Promise<WalletTransactionRow> {
    return tx.walletTransaction.create({
      data: {
        walletId,
        kind: entry.kind,
        amount: signedAmount,
        balanceAfter,
        title: entry.title,
        orderId: entry.orderId ?? null,
        orderPaymentId: entry.orderPaymentId ?? null,
      },
      select: TRANSACTION_SELECT,
    });
  }
}
