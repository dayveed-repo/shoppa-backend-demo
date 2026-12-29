import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { WalletsModule } from '../wallets/wallets.module.js';
import {
  ConversationOrderController,
  OrdersController,
} from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [PrismaModule, WalletsModule, ConversationsModule],
  controllers: [OrdersController, ConversationOrderController],
  providers: [OrdersService],
})
export class OrdersModule {}
