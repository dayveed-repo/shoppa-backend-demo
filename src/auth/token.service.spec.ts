import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'node:crypto';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  SESSION_ENDED_MESSAGE,
  TokenService,
} from './token.service.js';

const ACCESS_SECRET = 'access-secret-access-secret-access-secret';
const jwt = new JwtService({});
let prisma: FakePrisma;
let tokens: TokenService;

beforeEach(() => {
  prisma = createFakePrisma();
  tokens = new TokenService(
    jwt,
    new ConfigService({ JWT_ACCESS_SECRET: ACCESS_SECRET }),
    prisma as unknown as PrismaService,
  );
});

describe('TokenService.issue', () => {
  it('signs a 1-hour access token for the user', async () => {
    const { accessToken } = await tokens.issue('user-1');
    const { sub, iat, exp } = jwt.decode<{
      sub: string;
      iat: number;
      exp: number;
    }>(accessToken);
    expect(sub).toBe('user-1');
    expect(exp - iat).toBe(ACCESS_TOKEN_TTL_SECONDS);
    await expect(tokens.verifyAccess(accessToken)).resolves.toBe('user-1');
  });

  it('stores only a hash of the refresh token, expiring in 30 days', async () => {
    const { refreshToken } = await tokens.issue('user-1');
    const [row] = prisma.refreshTokens;
    expect(row.tokenHash).toBe(
      createHash('sha256').update(refreshToken).digest('hex'),
    );
    expect(row.tokenHash).not.toContain(refreshToken);
    const days = (row.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.99);
    expect(days).toBeLessThanOrEqual(30);
  });
});

describe('TokenService.rotate', () => {
  it('swaps a refresh token for a new pair; the old one stops working', async () => {
    const first = await tokens.issue('user-1');
    const second = await tokens.rotate(first.refreshToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await expect(tokens.verifyAccess(second.accessToken)).resolves.toBe(
      'user-1',
    );
    await expect(tokens.rotate(first.refreshToken)).rejects.toThrow(
      new UnauthorizedException(SESSION_ENDED_MESSAGE),
    );
    expect(prisma.refreshTokens).toHaveLength(1);
  });

  it('lets only one of two simultaneous refreshes with the same token win', async () => {
    const { refreshToken } = await tokens.issue('user-1');
    const results = await Promise.allSettled([
      tokens.rotate(refreshToken),
      tokens.rotate(refreshToken),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
  });

  it('refuses an unknown refresh token', async () => {
    await expect(tokens.rotate('made-up')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses an expired refresh token and deletes it', async () => {
    const { refreshToken } = await tokens.issue('user-1');
    prisma.refreshTokens[0].expiresAt = new Date(Date.now() - 1000);
    await expect(tokens.rotate(refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.refreshTokens).toHaveLength(0);
  });
});

describe('TokenService.revoke', () => {
  it("deletes the user's own refresh token", async () => {
    const { refreshToken } = await tokens.issue('user-1');
    await tokens.revoke('user-1', refreshToken);
    await expect(tokens.rotate(refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("can't delete someone else's", async () => {
    const { refreshToken } = await tokens.issue('user-1');
    await tokens.revoke('user-2', refreshToken);
    expect(prisma.refreshTokens).toHaveLength(1);
  });
});

describe('TokenService.verifyAccess', () => {
  it('refuses a token signed with another secret', async () => {
    const forged = await jwt.signAsync(
      {},
      { secret: 'x'.repeat(40), subject: 'user-1', audience: 'shoppa:access' },
    );
    await expect(tokens.verifyAccess(forged)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses a sign-up pass used as an access token', async () => {
    const pass = await jwt.signAsync(
      {},
      {
        secret: ACCESS_SECRET,
        subject: '+2348031234567',
        audience: 'shoppa:signup',
      },
    );
    await expect(tokens.verifyAccess(pass)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses an expired token', async () => {
    const old = await jwt.signAsync(
      { exp: Math.floor(Date.now() / 1000) - 1 },
      { secret: ACCESS_SECRET, subject: 'user-1', audience: 'shoppa:access' },
    );
    await expect(tokens.verifyAccess(old)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

describe('TokenService.readAccess', () => {
  it('gives the user and when the token runs out', async () => {
    const { accessToken } = await tokens.issue('user-1');
    const { exp } = jwt.decode<{ exp: number }>(accessToken);
    await expect(tokens.readAccess(accessToken)).resolves.toEqual({
      userId: 'user-1',
      expiresAt: new Date(exp * 1000),
    });
  });

  it('refuses a bad token like verifyAccess', async () => {
    await expect(tokens.readAccess('not-a-token')).rejects.toThrow(
      new UnauthorizedException(SESSION_ENDED_MESSAGE),
    );
  });
});
