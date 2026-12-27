import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  RequestCodeResponse,
  VerifyCodeResponse,
} from './auth.schemas.js';
import { SignupTokenService } from './signup-token.service.js';

/** Seconds before the app may ask for the code again. */
export const RESEND_AFTER_SECONDS = 30;

export const PHONE_TAKEN_MESSAGE =
  'This phone number already has an account. Log in instead.';
export const INCORRECT_CODE_MESSAGE = 'Incorrect code.';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly signupTokens: SignupTokenService,
  ) {}

  /**
   * Step 1 of sign-up. There is no SMS service yet: the code is the fixed
   * `OTP_CODE`, so nothing is sent. A number that already has an account is
   * refused here, so the user can go to Log in straight away.
   */
  async requestCode(phone: string): Promise<RequestCodeResponse> {
    await this.ensurePhoneIsFree(phone);
    return { expiresInSeconds: RESEND_AFTER_SECONDS };
  }

  /** Checks the code and returns the 30-minute sign-up pass for this phone. */
  async verifyCode(phone: string, code: string): Promise<VerifyCodeResponse> {
    if (!this.codeMatches(code)) {
      throw new UnauthorizedException(INCORRECT_CODE_MESSAGE);
    }
    // Checked again: the number may have been registered since the code was sent.
    await this.ensurePhoneIsFree(phone);
    return { signupToken: await this.signupTokens.issue(phone) };
  }

  private codeMatches(code: string): boolean {
    const expected = Buffer.from(this.config.getOrThrow<string>('OTP_CODE'));
    const given = Buffer.from(code);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  private async ensurePhoneIsFree(phone: string): Promise<void> {
    const existing = await this.prisma.user.findUnique({
      where: { phone },
      select: { id: true },
    });
    if (existing) throw new ConflictException(PHONE_TAKEN_MESSAGE);
  }
}
