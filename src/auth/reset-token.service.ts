import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service.js';

/** Lifetime of the pass between verifying the code and setting the password. */
export const RESET_TOKEN_TTL_SECONDS = 30 * 60;

const AUDIENCE = 'shoppa:password-reset';

export const RESET_EXPIRED_MESSAGE =
  'Your code has expired. Request a new one.';

/** What a valid pass proves: who it's for, and when it was issued (ms). */
export interface ResetPass {
  userId: string;
  issuedAt: number;
}

/**
 * The password-reset pass (prompts/07-profile-password.md). Signed with
 * `JWT_ACCESS_SECRET` but under its own audience: access tokens are checked
 * for `shoppa:access`, so a pass can't be used to sign in, and this check
 * wants `shoppa:password-reset`, so an access token can't reset a password.
 *
 * It works once: it carries its issue time in milliseconds, and a pass
 * issued before the user's last password change is refused.
 */
@Injectable()
export class ResetTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private get secret(): string {
    return this.config.getOrThrow<string>('JWT_ACCESS_SECRET');
  }

  issue(userId: string): Promise<string> {
    return this.jwt.signAsync(
      { issuedAtMs: Date.now() },
      {
        secret: this.secret,
        subject: userId,
        audience: AUDIENCE,
        expiresIn: RESET_TOKEN_TTL_SECONDS,
      },
    );
  }

  /** The pass's details when it is this user's, unexpired and unused; else 401. */
  async verify(token: string, userId: string): Promise<ResetPass> {
    let pass: ResetPass;
    try {
      const payload = await this.jwt.verifyAsync<{
        sub?: string;
        issuedAtMs?: number;
      }>(token, { secret: this.secret, audience: AUDIENCE });
      if (payload.sub !== userId || typeof payload.issuedAtMs !== 'number') {
        throw new Error('not this user’s pass');
      }
      pass = { userId, issuedAt: payload.issuedAtMs };
    } catch {
      throw new UnauthorizedException(RESET_EXPIRED_MESSAGE);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordChangedAt: true },
    });
    const changedAt = user?.passwordChangedAt?.getTime();
    if (!user || (changedAt !== undefined && pass.issuedAt <= changedAt)) {
      throw new UnauthorizedException(RESET_EXPIRED_MESSAGE);
    }
    return pass;
  }
}
