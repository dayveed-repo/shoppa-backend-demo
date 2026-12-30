import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RequestCodeResponse, ResetCodeResponse } from './auth.schemas.js';
import { AuthService, RESEND_AFTER_SECONDS } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { ResetTokenService } from './reset-token.service.js';
import { TokenService, type TokenPair } from './token.service.js';

/**
 * Forgot password while signed in (prompts/07-profile-password.md): a code
 * to the user's own phone, a 30-minute pass for the right code, then the
 * new password. Saving it signs out every other phone.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly passwords: PasswordService,
    private readonly resetTokens: ResetTokenService,
    private readonly tokens: TokenService,
  ) {}

  /** No SMS service yet: the code is the fixed `OTP_CODE`, so nothing is sent. */
  requestCode(): RequestCodeResponse {
    return { expiresInSeconds: RESEND_AFTER_SECONDS };
  }

  async verifyCode(userId: string, code: string): Promise<ResetCodeResponse> {
    this.auth.checkCode(code);
    return { resetToken: await this.resetTokens.issue(userId) };
  }

  /**
   * Saves the new hash and the change time (which uses up the pass) and
   * deletes every refresh token in one transaction, then gives this phone a
   * fresh pair. Other phones' access tokens run out within the hour.
   */
  async setPassword(
    userId: string,
    resetToken: string,
    password: string,
  ): Promise<TokenPair> {
    await this.resetTokens.verify(resetToken, userId);
    const passwordHash = await this.passwords.hash(password);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash, passwordChangedAt: new Date() },
      }),
      this.prisma.refreshToken.deleteMany({ where: { userId } }),
    ]);
    return this.tokens.issue(userId);
  }
}
