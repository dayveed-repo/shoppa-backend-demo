import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import { MyPostsController } from './my-posts.controller.js';
import { PostsController } from './posts.controller.js';
import { PostsService } from './posts.service.js';

@Module({
  imports: [PrismaModule, UploadsModule],
  controllers: [PostsController, MyPostsController],
  providers: [PostsService],
})
export class PostsModule {}
