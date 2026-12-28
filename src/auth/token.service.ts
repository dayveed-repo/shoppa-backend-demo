import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Lifetimes (prompts/01-auth.md). */
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const REFRESH_TOKEN_TTL_DAYS = 30;

const ACCESS_AUDIENCE = 'shoppa:access';

export const SESSION_ENDED_MESSAGE =
  'Your session has ended. Please log in again.';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

/**
 * Access tokens are JWTs (1 hour, own secret and audience). Refresh tokens
 * are random 256-bit strings: only their SHA-256 is stored, each one works
 * once (refreshing replaces it), and log out deletes it.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private get accessSecret(): string {
    return this.config.getOrThrow<string>('JWT_ACCESS_SECRET');
  }

  /** A fresh access token and a new stored refresh token for this user. */
  async issue(userId: string): Promise<TokenPair> {
    const refreshToken = randomBytes(32).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(
          Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
        ),
      },
    });
    return { accessToken: await this.signAccess(userId), refreshToken };
  }

  /**
   * Swaps a refresh token for a new pair. The old row is deleted and read in
   * one statement, so two requests racing with the same token can't both
   * win, and there's no transaction to time out on a cold database.
   */
  async rotate(refreshToken: string): Promise<TokenPair> {
    const row = await this.prisma.refreshToken
      .delete({ where: { tokenHash: sha256(refreshToken) } })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2025'
        ) {
          return null; // unknown, already used, or logged out
        }
        throw error;
      });
    if (!row || row.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException(SESSION_ENDED_MESSAGE);
    }
    return this.issue(row.userId);
  }

  /** Log out: deletes this refresh token if it belongs to the user. */
  async revoke(userId: string, refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.deleteMany({
      where: { userId, tokenHash: sha256(refreshToken) },
    });
  }

  /** The user id in a valid access token, or 401. */
  async verifyAccess(accessToken: string): Promise<string> {
    return (await this.readAccess(accessToken)).userId;
  }

  /**
   * Checks an access token and also says when it runs out, so a socket can
   * be closed at that moment (prompts/05-messaging.md). 401 when it's bad.
   */
  async readAccess(
    accessToken: string,
  ): Promise<{ userId: string; expiresAt: Date }> {
    try {
      const payload = await this.jwt.verifyAsync<{
        sub?: string;
        exp?: number;
      }>(accessToken, { secret: this.accessSecret, audience: ACCESS_AUDIENCE });
      if (!payload.sub || !payload.exp) throw new Error('incomplete token');
      return { userId: payload.sub, expiresAt: new Date(payload.exp * 1000) };
    } catch {
      throw new UnauthorizedException(SESSION_ENDED_MESSAGE);
    }
  }

  private signAccess(userId: string): Promise<string> {
    return this.jwt.signAsync(
      {},
      {
        secret: this.accessSecret,
        subject: userId,
        audience: ACCESS_AUDIENCE,
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      },
    );
  }
}
