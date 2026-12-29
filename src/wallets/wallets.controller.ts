import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator.js';
import { pagingQuerySchema, type PagingQuery } from '../common/paging.js';
import type {
  WalletResponse,
  WalletTransactionPage,
  WalletTransactionResponse,
} from './wallet.response.js';
import { topUpSchema, type TopUpBody } from './wallets.schemas.js';
import { WalletsService } from './wallets.service.js';

/** 10 top-ups a minute per user (prompts/06-wallet-payments.md). */
export const TOP_UP_LIMIT = { default: { limit: 10, ttl: 60_000 } };

/** The caller's own wallet. There is no route to anyone else's. */
@Controller('me/wallet')
export class WalletsController {
  constructor(private readonly wallets: WalletsService) {}

  @Get()
  async getMine(
    @CurrentUser() user: AuthUser,
  ): Promise<{ wallet: WalletResponse }> {
    return { wallet: await this.wallets.getMine(user.id) };
  }

  @Get('transactions')
  listTransactions(
    @CurrentUser() user: AuthUser,
    @Query({ schema: pagingQuerySchema }) query: PagingQuery,
  ): Promise<WalletTransactionPage> {
    return this.wallets.listTransactions(user.id, query);
  }

  /** 201 for a new top-up, 200 with the first result for a repeated `clientId`. */
  @Post('top-ups')
  @Throttle(TOP_UP_LIMIT)
  async topUp(
    @CurrentUser() user: AuthUser,
    @Body({ schema: topUpSchema }) body: TopUpBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{
    transaction: WalletTransactionResponse;
    wallet: WalletResponse;
  }> {
    const { result, created } = await this.wallets.topUp(user.id, body);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return result;
  }
}
