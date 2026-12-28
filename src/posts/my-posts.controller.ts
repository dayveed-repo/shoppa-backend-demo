import { Controller, Get, Param, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator.js';
import type { PostPage, PostResponse } from './post.response.js';
import {
  listMyPostsQuerySchema,
  type ListMyPostsQuery,
} from './posts.schemas.js';
import { PostsService } from './posts.service.js';

/**
 * The signed-in buyer's own posts (prompts/03-my-posts.md). `/posts` is kept
 * for the shopper view later, which will show different fields.
 */
@Controller('me/posts')
export class MyPostsController {
  constructor(private readonly posts: PostsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: listMyPostsQuerySchema }) query: ListMyPostsQuery,
  ): Promise<PostPage> {
    return this.posts.listMine(user.id, query);
  }

  @Get(':id')
  async findOne(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<{ post: PostResponse }> {
    return { post: await this.posts.findMine(user.id, id) };
  }
}
