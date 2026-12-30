import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { taken } from '../auth/auth.service.js';
import { SESSION_ENDED_MESSAGE } from '../auth/token.service.js';
import { CloudinaryService } from '../uploads/cloudinary.service.js';
import type { UploadedImage } from '../uploads/image-file.pipe.js';
import { toUserResponse, type UserResponse } from './user.response.js';
import type { UpdateProfileBody } from './users.schemas.js';

export const NOTHING_TO_SAVE_MESSAGE = 'Change something to save.';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  /** The signed-in user. A token for a deleted account counts as signed out. */
  async findMe(id: string): Promise<UserResponse> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new UnauthorizedException(SESSION_ENDED_MESSAGE);
    return toUserResponse(user);
  }

  /**
   * Saves the fields that were sent, and a new photo if one came. The email
   * is checked first (the user's own email isn't a clash), so a taken email
   * never leaves an unused photo in Cloudinary. The unique index still
   * catches a clash that sneaks in between (prompts/07-profile-password.md).
   */
  async updateMe(
    id: string,
    body: UpdateProfileBody,
    avatar?: UploadedImage,
  ): Promise<UserResponse> {
    const data: Prisma.UserUpdateInput = {
      ...(body.firstName !== undefined && { firstName: body.firstName }),
      ...(body.lastName !== undefined && { lastName: body.lastName }),
      ...(body.email !== undefined && { email: body.email }),
    };
    if (Object.keys(data).length === 0 && !avatar) {
      throw new BadRequestException(NOTHING_TO_SAVE_MESSAGE);
    }

    if (body.email !== undefined) {
      const clash = await this.prisma.user.findFirst({
        where: { email: body.email, id: { not: id } },
        select: { id: true },
      });
      if (clash) throw taken('email');
    }

    if (avatar) {
      data.avatarUrl = await this.cloudinary.uploadAvatar(avatar.buffer);
    }

    try {
      return toUserResponse(
        await this.prisma.user.update({ where: { id }, data }),
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') throw taken('email');
        if (error.code === 'P2025') {
          throw new UnauthorizedException(SESSION_ENDED_MESSAGE);
        }
      }
      throw error;
    }
  }
}
