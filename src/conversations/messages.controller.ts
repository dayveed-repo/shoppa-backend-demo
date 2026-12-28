import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator.js';
import type { PagingQuery } from '../common/paging.js';
import type { MessagePage, MessageResponse } from './message.response.js';
import {
  messagePagingQuerySchema,
  sendMessageSchema,
  type SendMessageBody,
} from './messages.schemas.js';
import { MessagesService } from './messages.service.js';

/** 30 messages a minute per user (prompts/05-messaging.md). */
export const SEND_MESSAGE_LIMIT = { default: { limit: 30, ttl: 60_000 } };

/** A chat's messages, for its two people only. */
@Controller('me/conversations/:id')
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Get('messages')
  list(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query({ schema: messagePagingQuerySchema }) query: PagingQuery,
  ): Promise<MessagePage> {
    return this.messages.list(user.id, id, query);
  }

  /** 201 for a new message, 200 with the first copy for a repeated `clientId`. */
  @Post('messages')
  @Throttle(SEND_MESSAGE_LIMIT)
  async send(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: sendMessageSchema }) body: SendMessageBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: MessageResponse }> {
    const { message, created } = await this.messages.send(user.id, id, body);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return { message };
  }

  @Post('read')
  @HttpCode(HttpStatus.OK)
  markRead(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<{ read: number; readAt: string | null }> {
    return this.messages.markRead(user.id, id);
  }
}
