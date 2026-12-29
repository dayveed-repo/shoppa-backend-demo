import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AccountNumberCipher } from './account-number.js';
import {
  MockPaymentProvider,
  PAYMENT_PROVIDER,
} from './mock-payment.provider.js';
import { MoneyRequestsService } from './money-requests.service.js';
import { WalletsController } from './wallets.controller.js';
import { WalletsService } from './wallets.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [WalletsController],
  providers: [
    AccountNumberCipher,
    MoneyRequestsService,
    WalletsService,
    { provide: PAYMENT_PROVIDER, useClass: MockPaymentProvider },
  ],
  exports: [WalletsService, MoneyRequestsService],
})
export class WalletsModule {}
