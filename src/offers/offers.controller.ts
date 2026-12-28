import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator.js';
import { pagingQuerySchema, type PagingQuery } from '../common/paging.js';
import type { OfferPage, OfferResponse } from './offer.response.js';
import { createOfferSchema, type CreateOfferBody } from './offers.schemas.js';
import { OffersService } from './offers.service.js';

/** 10 offers a minute per user (prompts/04-offers.md). */
export const CREATE_OFFER_LIMIT = { default: { limit: 10, ttl: 60_000 } };

/** A shopper acting on someone else's post, so not under `/me`. */
@Controller('posts/:postId/offers')
export class OffersController {
  constructor(private readonly offers: OffersService) {}

  @Post()
  @Throttle(CREATE_OFFER_LIMIT)
  async create(
    @CurrentUser() user: AuthUser,
    @Param('postId') postId: string,
    @Body({ schema: createOfferSchema }) body: CreateOfferBody,
  ): Promise<{ offer: OfferResponse }> {
    return { offer: await this.offers.create(user.id, postId, body) };
  }
}

/** The offers on the signed-in buyer's own post. */
@Controller('me/posts/:postId/offers')
export class MyPostOffersController {
  constructor(private readonly offers: OffersService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('postId') postId: string,
    @Query({ schema: pagingQuerySchema }) query: PagingQuery,
  ): Promise<OfferPage> {
    return this.offers.listForMyPost(user.id, postId, query);
  }
}
