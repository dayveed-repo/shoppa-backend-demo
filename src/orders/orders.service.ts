import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UUID } from '../common/uuid.js';
import { ChatEventsService } from '../conversations/chat-events.service.js';
import {
  CONVERSATION_NOT_FOUND,
  inChat,
} from '../conversations/conversations.service.js';
import { planOrderPayments } from '../posts/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { WalletResponse } from '../wallets/wallet.response.js';
import {
  MoneyRequestsService,
  type MoneyResult,
  type MoneyTx,
} from '../wallets/money-requests.service.js';
import { WalletsService } from '../wallets/wallets.service.js';
import {
  ORDER_SELECT,
  paymentTitle,
  toOrderResponse,
  type OrderResponse,
  type OrderRow,
} from './order.response.js';
import type { ConfirmOrderBody, PayPaymentsBody } from './orders.schemas.js';

export const ORDER_NOT_FOUND = 'Order not found.';
export const ONLY_BUYER_PAYS = 'Only the buyer can pay for this offer.';
export const POST_HAS_ORDER = 'This post already has an order.';
export const OFFER_DECLINED = 'This offer was declined.';
export const NOTHING_LEFT = 'Nothing is left to pay.';
export const ORDER_CHANGED = 'This order just changed. Check it and try again.';
export const ORDER_COMPLETE = 'This order is complete.';
export const ONLY_BUYER_PAYS_ORDER = 'Only the buyer can pay for this order.';
export const ONLY_BUYER_CONFIRMS = 'Only the buyer can confirm delivery.';
export const SHOPPER_WALLET_FULL =
  "The shopper's wallet is full, so this payment can't be released yet.";

/** What a payment returns: the order and the buyer's wallet after it. */
export interface OrderAndWallet {
  order: OrderResponse;
  wallet: WalletResponse;
}

/**
 * Orders: paying an offer from the wallet (prompts/06-wallet-payments.md).
 * Shoppa holds what the buyer pays on the order (`heldAmount`) until the
 * buyer confirms delivery. Every money step runs through
 * `MoneyRequestsService.once`, so a repeat counts once and a failure saves
 * nothing.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wallets: WalletsService,
    private readonly moneyRequests: MoneyRequestsService,
    private readonly events: ChatEventsService,
  ) {}

  /**
   * The buyer pays the chat's offer: makes the order with its payments (what
   * the post chose, split from the offer price), pays the first `count`, and
   * in the same transaction moves the post and this offer to IN_PROGRESS
   * and declines the post's other offers.
   */
  async payOffer(
    userId: string,
    conversationId: string,
    body: PayPaymentsBody,
  ): Promise<MoneyResult<OrderAndWallet>> {
    const chat = await this.chatToPay(userId, conversationId);
    if (chat.offer.status === 'DECLINED') {
      throw new ConflictException(OFFER_DECLINED);
    }
    const count = planOrderPayments(
      chat.post.paymentType,
      chat.offer.priceAmount,
      new Date(),
    ).length;
    if (body.count > count) {
      throw new BadRequestException(
        count === 1
          ? 'This offer is paid in one payment.'
          : `Choose between 1 and ${count} payments.`,
      );
    }

    const wallet = await this.wallets.ensure(userId);
    const outcome = await this.moneyRequests.once(
      userId,
      body.clientId,
      'PAY',
      { conversationId, count: body.count, order: 'new' },
      async (tx) => {
        // The post first: its row lock makes a second payment for the same
        // post wait, then find the post taken.
        const post = await tx.post.updateMany({
          where: { id: chat.post.id, status: 'OPEN' },
          data: { status: 'IN_PROGRESS' },
        });
        if (post.count === 0) throw new ConflictException(POST_HAS_ORDER);

        const offer = await tx.offer.updateMany({
          where: { id: chat.offer.id, status: 'PENDING' },
          data: { status: 'IN_PROGRESS' },
        });
        if (offer.count === 0) throw new ConflictException(OFFER_DECLINED);

        await tx.offer.updateMany({
          where: {
            postId: chat.post.id,
            id: { not: chat.offer.id },
            status: 'PENDING',
          },
          data: { status: 'DECLINED' },
        });

        const plans = planOrderPayments(
          chat.post.paymentType,
          chat.offer.priceAmount,
          new Date(),
        );
        const order = await tx.order.create({
          data: {
            postId: chat.post.id,
            offerId: chat.offer.id,
            buyerId: userId,
            shopperId: chat.shopperId,
            priceAmount: chat.offer.priceAmount,
            currency: chat.offer.currency,
            paymentType: chat.post.paymentType,
            payments: {
              create: plans.map(({ position, amount, dueOn }) => ({
                position,
                amount,
                dueOn,
              })),
            },
          },
          select: ORDER_SELECT,
        });

        const paid = await this.payPayments(
          tx,
          order,
          body.count,
          chat.post.category,
          wallet.id,
        );
        return {
          order: toOrderResponse(paid),
          wallet: await this.wallets.read(tx, wallet.id),
        };
      },
    );

    if (outcome.created) {
      this.events.orderUpdated(conversationId, chat, outcome.result.order);
    }
    return outcome;
  }

  /**
   * The buyer pays the next `count` unpaid payments, in order. Payments can
   * be made before their pay-by date.
   */
  async payNext(
    userId: string,
    orderId: string,
    body: PayPaymentsBody,
  ): Promise<MoneyResult<OrderAndWallet>> {
    const order = await this.orderOf(userId, orderId);
    if (order.buyerId !== userId) {
      throw new ForbiddenException(ONLY_BUYER_PAYS_ORDER);
    }
    const category = await this.categoryOf(order.postId);
    const wallet = await this.wallets.ensure(userId);

    const outcome = await this.moneyRequests.once(
      userId,
      body.clientId,
      'PAY',
      { orderId, count: body.count },
      async (tx) => {
        const fresh = await this.lockActive(tx, orderId);
        const paid = await this.payPayments(
          tx,
          fresh,
          body.count,
          category,
          wallet.id,
        );
        return {
          order: toOrderResponse(paid),
          wallet: await this.wallets.read(tx, wallet.id),
        };
      },
    );
    this.announce(outcome, order);
    return outcome;
  }

  /**
   * The buyer confirms delivery: pays every payment still unpaid, then moves
   * everything the order holds (the full offer price) to the shopper's
   * wallet, and completes the order, the offer and the post. One
   * transaction: if the buyer is short, nothing happens.
   */
  async confirm(
    userId: string,
    orderId: string,
    body: ConfirmOrderBody,
  ): Promise<MoneyResult<OrderAndWallet>> {
    const order = await this.orderOf(userId, orderId);
    if (order.buyerId !== userId) {
      throw new ForbiddenException(ONLY_BUYER_CONFIRMS);
    }
    const category = await this.categoryOf(order.postId);
    const buyerWallet = await this.wallets.ensure(userId);
    const shopperWallet = await this.wallets.ensure(order.shopperId);

    const outcome = await this.moneyRequests.once(
      userId,
      body.clientId,
      'CONFIRM',
      { orderId },
      async (tx) => {
        let fresh = await this.lockActive(tx, orderId);
        const unpaid = fresh.payments.filter((p) => !p.paidAt).length;
        if (unpaid > 0) {
          fresh = await this.payPayments(
            tx,
            fresh,
            unpaid,
            category,
            buyerWallet.id,
          );
        }

        await this.wallets.credit(
          tx,
          shopperWallet.id,
          {
            kind: 'PAYOUT',
            amount: fresh.heldAmount,
            title: `${category} · payout`,
            orderId,
          },
          () => new ConflictException(SHOPPER_WALLET_FULL),
        );
        const done = await tx.order.update({
          where: { id: orderId },
          data: {
            heldAmount: { decrement: fresh.heldAmount },
            status: 'COMPLETED',
            completedAt: new Date(),
          },
          select: ORDER_SELECT,
        });
        await tx.offer.updateMany({
          where: { id: fresh.offerId },
          data: { status: 'COMPLETED' },
        });
        await tx.post.updateMany({
          where: { id: fresh.postId },
          data: { status: 'COMPLETED' },
        });
        return {
          order: toOrderResponse(done),
          wallet: await this.wallets.read(tx, buyerWallet.id),
        };
      },
    );
    this.announce(outcome, order);
    return outcome;
  }

  /** One order, to its buyer or its shopper. Anyone else gets the same 404 as a missing one. */
  async findMine(userId: string, orderId: string): Promise<OrderResponse> {
    return toOrderResponse(await this.orderOf(userId, orderId));
  }

  /**
   * Pays the next `count` unpaid payments, in order, from the buyer's wallet:
   * one debit for the total (or 409 with the shortfall), one history row per
   * payment, and the total added to the order's held amount.
   */
  private async payPayments(
    tx: MoneyTx,
    order: OrderRow,
    count: number,
    category: string,
    walletId: string,
  ): Promise<OrderRow> {
    const unpaid = order.payments
      .filter((p) => !p.paidAt)
      .sort((a, b) => a.position - b.position);
    if (unpaid.length === 0) throw new ConflictException(NOTHING_LEFT);
    if (count > unpaid.length) {
      throw new BadRequestException(
        `You can pay up to ${unpaid.length} more payment${unpaid.length === 1 ? '' : 's'}.`,
      );
    }
    const toPay = unpaid.slice(0, count);

    // Only payments still unpaid: one paid at the same moment by another
    // request can't be paid twice.
    const marked = await tx.orderPayment.updateMany({
      where: { id: { in: toPay.map((p) => p.id) }, paidAt: null },
      data: { paidAt: new Date() },
    });
    if (marked.count !== toPay.length) {
      throw new ConflictException(ORDER_CHANGED);
    }

    await this.wallets.debit(
      tx,
      walletId,
      toPay.map((p) => ({
        kind: 'PAYMENT' as const,
        amount: p.amount,
        title: paymentTitle(category, p.position, order.payments.length),
        orderId: order.id,
        orderPaymentId: p.id,
      })),
    );

    const total = toPay.reduce((sum, p) => sum + p.amount, 0);
    return tx.order.update({
      where: { id: order.id },
      data: { heldAmount: { increment: total } },
      select: ORDER_SELECT,
    });
  }

  /** The order if the user is its buyer or shopper, else 404. */
  async orderOf(userId: string, orderId: string): Promise<OrderRow> {
    if (!UUID.test(orderId)) throw new NotFoundException(ORDER_NOT_FOUND);
    const row = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        OR: [{ buyerId: userId }, { shopperId: userId }],
      },
      select: ORDER_SELECT,
    });
    if (!row) throw new NotFoundException(ORDER_NOT_FOUND);
    return row;
  }

  /**
   * Locks the order's row for this transaction (so a payment and a
   * confirmation at the same moment take turns, always locking the order
   * first) and reads it fresh. 409 once it's complete.
   */
  private async lockActive(tx: MoneyTx, orderId: string): Promise<OrderRow> {
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: 'ACTIVE' },
      data: { updatedAt: new Date() },
    });
    if (count === 0) throw new ConflictException(ORDER_COMPLETE);
    return (await tx.order.findFirst({
      where: { id: orderId },
      select: ORDER_SELECT,
    }))!;
  }

  private async categoryOf(postId: string): Promise<string> {
    const post = await this.prisma.post.findFirst({
      where: { id: postId },
      select: { category: true },
    });
    return post!.category;
  }

  /** After a new payment or confirmation, both people in the chat hear of it. */
  private announce(
    outcome: MoneyResult<OrderAndWallet>,
    people: { buyerId: string; shopperId: string },
  ) {
    const conversationId = outcome.result.order.conversationId;
    if (outcome.created && conversationId) {
      this.events.orderUpdated(conversationId, people, outcome.result.order);
    }
  }

  /** The chat with what paying needs. 404 unless the user is in it; 403 for the shopper. */
  private async chatToPay(userId: string, conversationId: string) {
    if (!UUID.test(conversationId)) {
      throw new NotFoundException(CONVERSATION_NOT_FOUND);
    }
    const chat = await this.prisma.conversation.findFirst({
      where: { id: conversationId, ...inChat(userId) },
      select: {
        buyerId: true,
        shopperId: true,
        offer: {
          select: { id: true, status: true, priceAmount: true, currency: true },
        },
        post: { select: { id: true, category: true, paymentType: true } },
      },
    });
    if (!chat) throw new NotFoundException(CONVERSATION_NOT_FOUND);
    if (chat.buyerId !== userId) throw new ForbiddenException(ONLY_BUYER_PAYS);
    return chat;
  }
}
