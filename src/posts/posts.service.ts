import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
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

/** Post ids are UUIDs; anything else can't be a post (answered as 404). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CHILDREN = {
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
        include: CHILDREN,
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
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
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
      include: CHILDREN,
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
