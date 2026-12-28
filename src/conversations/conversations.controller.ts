import { Controller, Get, Param, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator.js';
import { pagingQuerySchema, type PagingQuery } from '../common/paging.js';
import type {
  ConversationDetail,
  ConversationPage,
} from './conversation.response.js';
import { ConversationsService } from './conversations.service.js';

/** The signed-in user's chats, as buyer or shopper (prompts/05-messaging.md). */
@Controller('me/conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: pagingQuerySchema }) query: PagingQuery,
  ): Promise<ConversationPage> {
    return this.conversations.listMine(user.id, query);
  }

  /** Declared before `:id` so "unread" isn't read as an id. */
  @Get('unread')
  unread(@CurrentUser() user: AuthUser): Promise<{ conversations: number }> {
    return this.conversations.countUnread(user.id);
  }

  @Get(':id')
  async findOne(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<{ conversation: ConversationDetail }> {
    return { conversation: await this.conversations.findMine(user.id, id) };
  }
}
