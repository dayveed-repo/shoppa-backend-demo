import { Injectable, NotFoundException } from '@nestjs/common';
import { pageInfo, skipFor, type PagingQuery } from '../common/paging.js';
import { UUID } from '../common/uuid.js';
import { ORDER_SELECT } from '../orders/order.response.js';
import { POST_CHILDREN } from '../posts/posts.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  toConversationDetail,
  toConversationSummary,
  type ConversationDetail,
  type ConversationPage,
} from './conversation.response.js';

export const CONVERSATION_NOT_FOUND = 'Conversation not found.';

const PERSON = {
  select: { id: true, firstName: true, lastName: true, avatarUrl: true },
} as const;

/** Chats the user is in, as buyer or shopper. */
export const inChat = (userId: string) => ({
  OR: [{ buyerId: userId }, { shopperId: userId }],
});

/** Messages the user hasn't read: sent by the other person, no read time. */
export const unreadFor = (userId: string) => ({
  senderId: { not: userId },
  readAt: null,
});

@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The user's chats, latest message first, with each one's last message and
   * how many of the other person's messages are still unread.
   */
  async listMine(
    userId: string,
    paging: PagingQuery,
  ): Promise<ConversationPage> {
    const where = inChat(userId);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.conversation.count({ where }),
      this.prisma.conversation.findMany({
        where,
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
        skip: skipFor(paging),
        take: paging.limit,
        select: {
          id: true,
          buyerId: true,
          lastMessageAt: true,
          post: { select: { id: true, category: true } },
          buyer: PERSON,
          shopper: PERSON,
          messages: {
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
            select: {
              id: true,
              senderId: true,
              body: true,
              createdAt: true,
              _count: { select: { images: true } },
            },
          },
          _count: {
            select: { messages: { where: unreadFor(userId) } },
          },
        },
      }),
    ]);
    return {
      conversations: rows.map((row) => toConversationSummary(row, userId)),
      ...pageInfo(paging, total),
    };
  }

  /** How many of the user's chats have at least one unread message (the tab dot). */
  async countUnread(userId: string): Promise<{ conversations: number }> {
    const conversations = await this.prisma.conversation.count({
      where: { ...inChat(userId), messages: { some: unreadFor(userId) } },
    });
    return { conversations };
  }

  /**
   * One chat with its offer and its post in full. A chat the user isn't in,
   * a missing one and a malformed id all answer the same 404.
   */
  async findMine(userId: string, id: string): Promise<ConversationDetail> {
    if (!UUID.test(id)) throw new NotFoundException(CONVERSATION_NOT_FOUND);
    const row = await this.prisma.conversation.findFirst({
      where: { id, ...inChat(userId) },
      select: {
        id: true,
        buyerId: true,
        buyer: PERSON,
        shopper: PERSON,
        offer: {
          select: {
            id: true,
            priceAmount: true,
            currency: true,
            status: true,
            order: { select: ORDER_SELECT },
          },
        },
        post: { include: POST_CHILDREN },
      },
    });
    if (!row) throw new NotFoundException(CONVERSATION_NOT_FOUND);
    return toConversationDetail(row, userId);
  }
}
