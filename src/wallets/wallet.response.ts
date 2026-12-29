import type { PageInfo } from '../common/paging.js';
import type { WalletTransactionKind } from '../generated/prisma/enums.js';

/** GET /me/wallet. Amounts in the smallest unit; only ever the caller's own. */
export interface WalletResponse {
  balanceAmount: number;
  currency: string;
  maxBalanceAmount: number;
  account: { bankName: string; number: string };
}

/** One history row. `amount` is positive in, negative out. */
export interface WalletTransactionResponse {
  id: string;
  kind: WalletTransactionKind;
  title: string;
  amount: number;
  balanceAfter: number;
  orderId: string | null;
  createdAt: string;
}

export interface WalletTransactionPage extends PageInfo {
  transactions: WalletTransactionResponse[];
}

/** A wallet row, as the wallet service reads it. */
export interface WalletRow {
  id: string;
  userId: string;
  balance: number;
  currency: string;
  accountNumberEnc: string;
}

export interface WalletTransactionRow {
  id: string;
  kind: WalletTransactionKind;
  title: string;
  amount: number;
  balanceAfter: number;
  orderId: string | null;
  createdAt: Date;
}

export function toTransactionResponse(
  row: WalletTransactionRow,
): WalletTransactionResponse {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    amount: row.amount,
    balanceAfter: row.balanceAfter,
    orderId: row.orderId,
    createdAt: row.createdAt.toISOString(),
  };
}
