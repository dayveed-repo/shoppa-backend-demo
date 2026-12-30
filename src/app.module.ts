import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccessTokenGuard } from './auth/access-token.guard.js';
import { AddressesModule } from './addresses/addresses.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ConversationsModule } from './conversations/conversations.module.js';
import { createValidationPipe } from './common/validation.pipe.js';
import { PrismaExceptionFilter } from './common/prisma-exception.filter.js';
import { UserThrottlerGuard } from './common/user-throttler.guard.js';
import { validateEnv } from './config/env.schema.js';
import { HealthModule } from './health/health.module.js';
import { OffersModule } from './offers/offers.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { PostsModule } from './posts/posts.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { UploadsModule } from './uploads/uploads.module.js';
import { UsersModule } from './users/users.module.js';
import { WalletsModule } from './wallets/wallets.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // 60 requests a minute by default (per user when signed in, else per IP);
    // sensitive routes lower it with @Throttle.
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 60 }] }),
    PrismaModule,
    HealthModule,
    AuthModule,
    UsersModule,
    UploadsModule,
    PostsModule,
    OffersModule,
    ConversationsModule,
    WalletsModule,
    OrdersModule,
    AddressesModule,
  ],
  providers: [
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
    // Guards run in this order. First: every route needs an access token
    // unless marked @Public(), which also tells the rate limit who is calling.
    { provide: APP_GUARD, useExisting: AccessTokenGuard },
    // Then the rate limit. Provided as ThrottlerGuard so tests can still
    // swap it with overrideProvider(ThrottlerGuard).
    { provide: ThrottlerGuard, useClass: UserThrottlerGuard },
    { provide: APP_GUARD, useExisting: ThrottlerGuard },
  ],
})
export class AppModule {}
