import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SESSION_ENDED_MESSAGE } from '../auth/token.service.js';
import { toUserResponse, type UserResponse } from './user.response.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** The signed-in user. A token for a deleted account counts as signed out. */
  async findMe(id: string): Promise<UserResponse> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new UnauthorizedException(SESSION_ENDED_MESSAGE);
    return toUserResponse(user);
  }
}
