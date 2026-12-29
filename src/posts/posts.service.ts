import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { pageInfo } from '../common/paging.js';
import { UUID } from '../common/uuid.js';
import { Prisma } from '../generated/prisma/client.js';
import { SESSION_ENDED_MESSAGE } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CloudinaryService } from '../uploads/cloudinary.service.js';
import { planInstalments, POST_CURRENCY, toMinorUnits } from './money.js';
import {
  toPostResponse,
  toPostSummary,
  type PostPage,
  type PostResponse,
} from './post.response.js';
import {
  ITEM_IMAGE_MESSAGE,
  type CreatePostBody,
  type ListMyPostsQuery,
} from './posts.schemas.js';

export const POST_NOT_FOUND = 'Post not found.';

/** A create's result: `created` is false when the `clientId` was already used. */
export interface CreatePostResult {
  post: PostResponse;
  created: boolean;
}

export const POST_CHILDREN = {
  items: { orderBy: { position: 'asc' } },
  instalments: { orderBy: { position: 'asc' } },
} as const;

@Injectable()
export class PostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  /**
   * Saves a post once per `clientId`: a repeat of the same request (a retry
   * after a lost reply) returns the buyer's first post with that `clientId`.
   * Two repeats at the same moment can't both save: the database keeps
   * `(buyer_id, client_id)` unique, and the loser returns the winner's post.
   */
  async createOnce(
    buyerId: string,
    body: CreatePostBody,
  ): Promise<CreatePostResult> {
    const earlier = await this.findByClientId(buyerId, body.clientId);
    if (earlier) return { post: earlier, created: false };
    try {
      return { post: await this.create(buyerId, body), created: true };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const saved = await this.findByClientId(buyerId, body.clientId);
        if (saved) return { post: saved, created: false };
      }
      throw error;
    }
  }

  /**
   * Saves a post for the signed-in buyer, with its items and instalment rows,
   * in one nested write: either all of it is saved or none of it.
   */
  async create(buyerId: string, body: CreatePostBody): Promise<PostResponse> {
    this.checkItemImages(body.items);

    const budgetAmount = toMinorUnits(body.budget);
    try {
      const post = await this.prisma.post.create({
        data: {
          buyerId,
          clientId: body.clientId ?? null,
          category: body.category,
          note: body.note,
          budgetAmount,
          currency: POST_CURRENCY,
          paymentType: body.paymentType,
          deliveryAddress: body.deliveryAddress,
          items: {
            create: body.items.map((item, position) => ({
              name: item.name,
              imageUrl: item.imageUrl ?? null,
              position,
            })),
          },
          instalments: {
            create: planInstalments(body.paymentType, budgetAmount),
          },
        },
        include: POST_CHILDREN,
      });
      return toPostResponse(post);
    } catch (error) {
      // The buyer's account is gone (token outlived it): treat as signed out.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new UnauthorizedException(SESSION_ENDED_MESSAGE);
      }
      throw error;
    }
  }

  private async findByClientId(
    buyerId: string,
    clientId: string | undefined,
  ): Promise<PostResponse | null> {
    if (!clientId) return null;
    const post = await this.prisma.post.findFirst({
      where: { buyerId, clientId },
      include: POST_CHILDREN,
    });
    return post ? toPostResponse(post) : null;
  }

  /**
   * One page of the buyer's own posts, newest first (id breaks ties so pages
   * stay stable). The count and the page are read together so they agree.
   */
  async listMine(
    buyerId: string,
    { status, page, limit }: ListMyPostsQuery,
  ): Promise<PostPage> {
    const where = status ? { buyerId, status } : { buyerId };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.post.count({ where }),
      this.prisma.post.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          category: true,
          budgetAmount: true,
          currency: true,
          paymentType: true,
          deliveryAddress: true,
          status: true,
          createdAt: true,
          _count: { select: { items: true } },
        },
      }),
    ]);
    return {
      posts: rows.map(toPostSummary),
      ...pageInfo({ page, limit }, total),
    };
  }

  /**
   * One of the buyer's own posts in full. Someone else's post, a missing one
   * and a malformed id all answer the same 404, so ids can't be probed.
   */
  async findMine(buyerId: string, id: string): Promise<PostResponse> {
    if (!UUID.test(id)) throw new NotFoundException(POST_NOT_FOUND);
    const post = await this.prisma.post.findFirst({
      where: { id, buyerId },
      include: POST_CHILDREN,
    });
    if (!post) throw new NotFoundException(POST_NOT_FOUND);
    return toPostResponse(post);
  }

  /** Photo links must be item photos in our own Cloudinary account. */
  private checkItemImages(items: CreatePostBody['items']): void {
    const fields: Record<string, string> = {};
    items.forEach((item, i) => {
      if (item.imageUrl && !this.cloudinary.isOwnItemImage(item.imageUrl)) {
        fields[`items.${i}.imageUrl`] = ITEM_IMAGE_MESSAGE;
      }
    });
    if (Object.keys(fields).length > 0) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: [ITEM_IMAGE_MESSAGE],
        fields,
      });
    }
  }
}
