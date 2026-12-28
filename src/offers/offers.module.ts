import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import {
  MyPostOffersController,
  OffersController,
} from './offers.controller.js';
import { OffersService } from './offers.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [OffersController, MyPostOffersController],
  providers: [OffersService],
})
export class OffersModule {}
