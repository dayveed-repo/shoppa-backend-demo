import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { SESSION_ENDED_MESSAGE } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CloudinaryService } from '../uploads/cloudinary.service.js';
import { planInstalments, POST_CURRENCY, toMinorUnits } from './money.js';
import { toPostResponse, type PostResponse } from './post.response.js';
import { ITEM_IMAGE_MESSAGE, type CreatePostBody } from './posts.schemas.js';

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
        include: {
          items: { orderBy: { position: 'asc' } },
          instalments: { orderBy: { position: 'asc' } },
        },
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
