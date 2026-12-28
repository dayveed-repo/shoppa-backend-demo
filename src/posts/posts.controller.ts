import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator.js';
import type { PostResponse } from './post.response.js';
import { createPostSchema, type CreatePostBody } from './posts.schemas.js';
import { PostsService } from './posts.service.js';

/** 10 posts a minute per user (prompts/02-create-post.md). */
export const CREATE_POST_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Controller('posts')
export class PostsController {
  constructor(private readonly posts: PostsService) {}

  /** JSON body; item photos are uploaded first via POST /uploads/item-images. */
  @Post()
  @Throttle(CREATE_POST_LIMIT)
  async create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createPostSchema }) body: CreatePostBody,
  ): Promise<{ post: PostResponse }> {
    return { post: await this.posts.create(user.id, body) };
  }
}
