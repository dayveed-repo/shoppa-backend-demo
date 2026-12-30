import {
  Body,
  Controller,
  Get,
  Patch,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator.js';
import {
  createAvatarFilePipe,
  IMAGE_UPLOAD_OPTIONS,
  type UploadedImage,
} from '../uploads/image-file.pipe.js';
import type { UserResponse } from './user.response.js';
import {
  updateProfileSchema,
  type UpdateProfileBody,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<{ user: UserResponse }> {
    return { user: await this.users.findMe(user.id) };
  }

  /** Multipart: any of firstName, lastName, email, plus an optional `avatar`. */
  @Patch('me')
  @UseInterceptors(FileInterceptor('avatar', IMAGE_UPLOAD_OPTIONS))
  async updateMe(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateProfileSchema }) body: UpdateProfileBody,
    @UploadedFile(createAvatarFilePipe()) avatar?: UploadedImage,
  ): Promise<{ user: UserResponse }> {
    return { user: await this.users.updateMe(user.id, body, avatar) };
  }
}
