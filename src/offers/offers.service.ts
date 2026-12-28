import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { pageInfo, skipFor, type PagingQuery } from '../common/paging.js';
import { UUID } from '../common/uuid.js';
import { Prisma } from '../generated/prisma/client.js';
import { SESSION_ENDED_MESSAGE } from '../auth/token.service.js';
import { POST_CURRENCY, toMinorUnits } from '../posts/money.js';
import { POST_NOT_FOUND } from '../posts/posts.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  toOfferResponse,
  toOfferSummary,
  type OfferPage,
  type OfferResponse,
} from './offer.response.js';
import type { CreateOfferBody } from './offers.schemas.js';

export const OWN_POST_MESSAGE = "You can't make an offer on your own post.";
export const NOT_OPEN_MESSAGE = "This post isn't taking offers.";
export const REPEAT_OFFER_MESSAGE =
  "You've already made an offer on this post.";

const isPrismaError = (
  error: unknown,
  code: string,
): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

@Injectable()
export class OffersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * A shopper's offer on someone else's open post. Saves the offer, its
   * conversation and the message as the conversation's first message in one
   * nested write: all of it or none of it.
   */
  async create(
    shopperId: string,
    postId: string,
    body: CreateOfferBody,
  ): Promise<OfferResponse> {
    if (!UUID.test(postId)) throw new NotFoundException(POST_NOT_FOUND);
    const post = await this.prisma.post.findFirst({
      where: { id: postId },
      select: { id: true, buyerId: true, status: true },
    });
    if (!post) throw new NotFoundException(POST_NOT_FOUND);
    if (post.buyerId === shopperId) {
      throw new ForbiddenException(OWN_POST_MESSAGE);
    }
    if (post.status !== 'OPEN') throw new ConflictException(NOT_OPEN_MESSAGE);

    const existing = await this.prisma.offer.findFirst({
      where: { postId, shopperId },
      select: { id: true },
    });
    if (existing) throw new ConflictException(REPEAT_OFFER_MESSAGE);

    // The offer's message is the chat's first, so the chat's last-message time is now.
    const now = new Date();
    try {
      const offer = await this.prisma.offer.create({
        data: {
          postId,
          shopperId,
          priceAmount: toMinorUnits(body.price),
          currency: POST_CURRENCY,
          conversation: {
            create: {
              postId,
              buyerId: post.buyerId,
              shopperId,
              lastMessageAt: now,
              messages: {
                create: {
                  senderId: shopperId,
                  body: body.message,
                  createdAt: now,
                },
              },
            },
          },
        },
        include: { conversation: { select: { id: true } } },
      });
      return toOfferResponse(offer);
    } catch (error) {
      // Two offers from the same shopper at once: the unique index catches the second.
      if (isPrismaError(error, 'P2002')) {
        throw new ConflictException(REPEAT_OFFER_MESSAGE);
      }
      // The shopper's account is gone (token outlived it): treat as signed out.
      if (isPrismaError(error, 'P2003')) {
        throw new UnauthorizedException(SESSION_ENDED_MESSAGE);
      }
      throw error;
    }
  }

  /**
   * One page of the offers on the caller's own post, newest first (id breaks
   * ties). Someone else's post answers the same 404 as GET /me/posts/:id.
   */
  async listForMyPost(
    buyerId: string,
    postId: string,
    paging: PagingQuery,
  ): Promise<OfferPage> {
    if (!UUID.test(postId)) throw new NotFoundException(POST_NOT_FOUND);
    const post = await this.prisma.post.findFirst({
      where: { id: postId, buyerId },
      select: { id: true },
    });
    if (!post) throw new NotFoundException(POST_NOT_FOUND);

    const where = { postId };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.offer.count({ where }),
      this.prisma.offer.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: skipFor(paging),
        take: paging.limit,
        select: {
          id: true,
          priceAmount: true,
          currency: true,
          status: true,
          createdAt: true,
          conversation: { select: { id: true } },
          shopper: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              avatarUrl: true,
            },
          },
        },
      }),
    ]);
    return { offers: rows.map(toOfferSummary), ...pageInfo(paging, total) };
  }
}
