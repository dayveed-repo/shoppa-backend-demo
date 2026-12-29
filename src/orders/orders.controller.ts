import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator.js';
import type { OrderResponse } from './order.response.js';
import {
  confirmOrderSchema,
  payPaymentsSchema,
  type ConfirmOrderBody,
  type PayPaymentsBody,
} from './orders.schemas.js';
import { OrdersService, type OrderAndWallet } from './orders.service.js';

/** Orders the caller is the buyer or the shopper of. */
@Controller('me/orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get(':id')
  async findMine(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<{ order: OrderResponse }> {
    return { order: await this.orders.findMine(user.id, id) };
  }

  /** Pays the next `count` payments. 201, or 200 for a repeated `clientId`. */
  @Post(':id/payments')
  async payNext(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: payPaymentsSchema }) body: PayPaymentsBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OrderAndWallet> {
    const { result, created } = await this.orders.payNext(user.id, id, body);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return result;
  }

  /** Pays the rest and pays the shopper. 200, first time and on a repeat. */
  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  async confirm(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: confirmOrderSchema }) body: ConfirmOrderBody,
  ): Promise<OrderAndWallet> {
    return (await this.orders.confirm(user.id, id, body)).result;
  }
}

/** Paying an offer, from its chat. */
@Controller('me/conversations')
export class ConversationOrderController {
  constructor(private readonly orders: OrdersService) {}

  /** 201 for a new order, 200 with the first result for a repeated `clientId`. */
  @Post(':id/order')
  async payOffer(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: payPaymentsSchema }) body: PayPaymentsBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OrderAndWallet> {
    const { result, created } = await this.orders.payOffer(user.id, id, body);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return result;
  }
}
