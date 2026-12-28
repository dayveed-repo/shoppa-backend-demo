import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { CloudinaryService } from '../../src/uploads/cloudinary.service.js';

export const FAKE_AVATAR_URL =
  'https://res.cloudinary.com/demo-cloud/image/upload/shoppa/avatars/e2e.png';

/**
 * The real app on the throwaway database. Two things are swapped: Cloudinary
 * (no uploads from tests) and the rate limit (flows make more than 5 calls a
 * minute; the limit itself is covered by the HTTP unit tests).
 */
export async function createE2eApp() {
  const uploadAvatar = vi.fn().mockResolvedValue(FAKE_AVATAR_URL);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CloudinaryService)
    .useValue({ uploadAvatar })
    .overrideProvider(ThrottlerGuard)
    .useValue({ canActivate: () => true })
    .compile();
  const app: INestApplication<App> = moduleRef.createNestApplication();
  await app.init();
  return { app, prisma: app.get(PrismaService), uploadAvatar };
}

/** Empties every table between tests (posts, items and tokens go with their users). */
export async function emptyTables(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "post_instalments", "post_items", "posts", "refresh_tokens", "users" RESTART IDENTITY CASCADE',
  );
}
