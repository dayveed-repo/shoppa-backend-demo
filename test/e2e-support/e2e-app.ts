import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { CloudinaryService } from '../../src/uploads/cloudinary.service.js';

export const FAKE_AVATAR_URL =
  'https://res.cloudinary.com/demo-cloud/image/upload/shoppa/avatars/e2e.png';
export const FAKE_ITEM_IMAGE_URL =
  'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/items/e2e.jpg';

/**
 * The real app on the throwaway database. Two things are swapped: Cloudinary
 * uploads (no uploads from tests; the photo-link check stays real) and the
 * rate limit (flows make more calls a minute than it allows; the limits
 * themselves are covered by the HTTP unit tests).
 */
export async function createE2eApp() {
  const uploadAvatar = vi.fn().mockResolvedValue(FAKE_AVATAR_URL);
  const uploadItemImage = vi.fn().mockResolvedValue(FAKE_ITEM_IMAGE_URL);
  const realCloudinary = new CloudinaryService(
    new ConfigService({ CLOUDINARY_URL: process.env.CLOUDINARY_URL }),
  );
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CloudinaryService)
    .useValue({
      uploadAvatar,
      uploadItemImage,
      isOwnItemImage: (url: string) => realCloudinary.isOwnItemImage(url),
    })
    .overrideProvider(ThrottlerGuard)
    .useValue({ canActivate: () => true })
    .compile();
  const app: INestApplication<App> = moduleRef.createNestApplication();
  await app.init();
  return {
    app,
    prisma: app.get(PrismaService),
    uploadAvatar,
    uploadItemImage,
  };
}

/** Empties every Shoppa table between tests. */
export async function emptyTables(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "addresses", "money_requests", "wallet_transactions", "wallets", "order_payments", "orders", "message_images", "messages", "conversations", "offers", "post_instalments", "post_items", "posts", "refresh_tokens", "users" RESTART IDENTITY CASCADE',
  );
}
