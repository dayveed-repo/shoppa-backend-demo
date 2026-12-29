import { Body, Controller, HttpStatus, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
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

  /**
   * JSON body; item photos are uploaded first via POST /uploads/item-images.
   * 201 for a new post, 200 with the first post for a repeated `clientId`.
   */
  @Post()
  @Throttle(CREATE_POST_LIMIT)
  async create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createPostSchema }) body: CreatePostBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ post: PostResponse }> {
    const { post, created } = await this.posts.createOnce(user.id, body);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return { post };
  }
}
