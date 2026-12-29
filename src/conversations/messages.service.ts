import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { pageInfo, skipFor, type PagingQuery } from '../common/paging.js';
import { UUID } from '../common/uuid.js';
import { Prisma } from '../generated/prisma/client.js';
import type { OfferStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CloudinaryService } from '../uploads/cloudinary.service.js';
import { ChatEventsService, type ChatPeople } from './chat-events.service.js';
import {
  CONVERSATION_NOT_FOUND,
  inChat,
  unreadFor,
} from './conversations.service.js';
import {
  MESSAGE_SELECT,
  toMessageResponse,
  type MessagePage,
  type MessageResponse,
  type MessageRow,
} from './message.response.js';
import {
  PHOTO_AGAIN,
  SEND_AGAIN,
  type SendMessageBody,
} from './messages.schemas.js';

/** Another offer on the post was paid: the chat can be read but not added to. */
export const CHAT_CLOSED = 'This offer was declined, so the chat is closed.';

/** A send's result: `created` is false when the `clientId` was already used. */
export interface SendResult {
  message: MessageResponse;
  created: boolean;
}

@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    private readonly events: ChatEventsService,
  ) {}

  /** A chat's messages, newest first. Only its two people can read them. */
  async list(
    userId: string,
    conversationId: string,
    paging: PagingQuery,
  ): Promise<MessagePage> {
    await this.chatOf(userId, conversationId);
    const where = { conversationId };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.message.count({ where }),
      this.prisma.message.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: skipFor(paging),
        take: paging.limit,
        select: MESSAGE_SELECT,
      }),
    ]);
    return {
      messages: rows.map((row) => toMessageResponse(row, userId)),
      ...pageInfo(paging, total),
    };
  }

  /**
   * Saves a message and moves its chat to the top, in one transaction, then
   * tells both people. A repeated `clientId` from the same sender returns the
   * first message instead of saving another, so the app can retry safely.
   */
  async send(
    userId: string,
    conversationId: string,
    body: SendMessageBody,
  ): Promise<SendResult> {
    const chat = await this.chatOf(userId, conversationId);
    if (chat.offerStatus === 'DECLINED') {
      throw new ForbiddenException(CHAT_CLOSED);
    }
    this.checkImages(body.images);

    const earlier = await this.findSent(userId, conversationId, body.clientId);
    if (earlier)
      return { message: toMessageResponse(earlier, userId), created: false };

    const now = new Date();
    let row: MessageRow;
    try {
      [row] = await this.prisma.$transaction([
        this.prisma.message.create({
          data: {
            conversationId,
            senderId: userId,
            clientId: body.clientId,
            body: body.body ?? null,
            createdAt: now,
            images: {
              create: body.images.map((image, position) => ({
                ...image,
                position,
              })),
            },
          },
          select: MESSAGE_SELECT,
        }),
        this.prisma.conversation.update({
          where: { id: conversationId },
          data: { lastMessageAt: now },
          select: { id: true },
        }),
      ]);
    } catch (error) {
      // Two copies of the same send raced: the other one was saved first.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const saved = await this.findSent(
          userId,
          conversationId,
          body.clientId,
        );
        if (saved)
          return { message: toMessageResponse(saved, userId), created: false };
      }
      throw error;
    }

    this.events.messageSent(conversationId, chat, row);
    return { message: toMessageResponse(row, userId), created: true };
  }

  /**
   * Marks the other person's unread messages in the chat as read, all with
   * the same time, and tells both people when anything changed.
   */
  async markRead(
    userId: string,
    conversationId: string,
  ): Promise<{ read: number; readAt: string | null }> {
    const chat = await this.chatOf(userId, conversationId);
    const readAt = new Date();
    const { count } = await this.prisma.message.updateMany({
      where: { conversationId, ...unreadFor(userId) },
      data: { readAt },
    });
    if (count === 0) return { read: 0, readAt: null };
    this.events.messagesRead(conversationId, chat, userId, readAt);
    return { read: count, readAt: readAt.toISOString() };
  }

  /** The chat's two people and its offer's status, or 404 when the user isn't one of them. */
  private async chatOf(
    userId: string,
    conversationId: string,
  ): Promise<ChatPeople & { offerStatus: OfferStatus }> {
    if (!UUID.test(conversationId)) {
      throw new NotFoundException(CONVERSATION_NOT_FOUND);
    }
    const chat = await this.prisma.conversation.findFirst({
      where: { id: conversationId, ...inChat(userId) },
      select: {
        buyerId: true,
        shopperId: true,
        offer: { select: { status: true } },
      },
    });
    if (!chat) throw new NotFoundException(CONVERSATION_NOT_FOUND);
    return {
      buyerId: chat.buyerId,
      shopperId: chat.shopperId,
      offerStatus: chat.offer.status,
    };
  }

  /**
   * The sender's earlier message with this `clientId`. One used in another
   * chat is a broken send, refused rather than shown in the wrong chat.
   */
  private async findSent(
    userId: string,
    conversationId: string,
    clientId: string,
  ): Promise<MessageRow | null> {
    const row = await this.prisma.message.findFirst({
      where: { senderId: userId, clientId },
      select: { ...MESSAGE_SELECT, conversationId: true },
    });
    if (!row) return null;
    if (row.conversationId !== conversationId) {
      throw new ConflictException(SEND_AGAIN);
    }
    return row;
  }

  /** Photo links must be chat photos in our own Cloudinary account. */
  private checkImages(images: SendMessageBody['images']): void {
    const fields: Record<string, string> = {};
    images.forEach((image, i) => {
      if (!this.cloudinary.isOwnMessageImage(image.url)) {
        fields[`images.${i}.url`] = PHOTO_AGAIN;
      }
    });
    if (Object.keys(fields).length > 0) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: [PHOTO_AGAIN],
        fields,
      });
    }
  }
}
