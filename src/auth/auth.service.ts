import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import { uniqueFields } from '../common/prisma-exception.filter.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UploadedImage } from '../uploads/image-file.pipe.js';
import { CloudinaryService } from '../uploads/cloudinary.service.js';
import { toUserResponse } from '../users/user.response.js';
import type {
  AuthResponse,
  RegisterBody,
  RequestCodeResponse,
  VerifyCodeResponse,
} from './auth.schemas.js';
import { PasswordService } from './password.service.js';
import { SignupTokenService } from './signup-token.service.js';
import { TokenService } from './token.service.js';

/** Seconds before the app may ask for the code again. */
export const RESEND_AFTER_SECONDS = 30;

export const PHONE_TAKEN_MESSAGE =
  'This phone number already has an account. Log in instead.';
export const EMAIL_TAKEN_MESSAGE = 'This email address already has an account.';
export const INCORRECT_CODE_MESSAGE = 'Incorrect code.';
export const LOGIN_FAILED_MESSAGE = 'Phone number or password is incorrect.';

/**
 * 409 that also says which field clashed, so the app can show it there.
 * Profile updates use it too.
 */
export function taken(field: 'phone' | 'email'): ConflictException {
  const message = field === 'phone' ? PHONE_TAKEN_MESSAGE : EMAIL_TAKEN_MESSAGE;
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message,
    fields: { [field]: message },
  });
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly signupTokens: SignupTokenService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  /**
   * Step 1 of sign-up. There is no SMS service yet: the code is the fixed
   * `OTP_CODE`, so nothing is sent. A number that already has an account is
   * refused here, so the user can go to Log in straight away.
   */
  async requestCode(phone: string): Promise<RequestCodeResponse> {
    await this.ensureFree({ phone });
    return { expiresInSeconds: RESEND_AFTER_SECONDS };
  }

  /** Checks the code and returns the 30-minute sign-up pass for this phone. */
  async verifyCode(phone: string, code: string): Promise<VerifyCodeResponse> {
    this.checkCode(code);
    // Checked again: the number may have been registered since the code was sent.
    await this.ensureFree({ phone });
    return { signupToken: await this.signupTokens.issue(phone) };
  }

  /**
   * Creates the account for the phone in the sign-up pass. Clashes are
   * checked before the photo is uploaded, so a taken email costs no upload;
   * the unique indexes still catch a clash that sneaks in between.
   */
  async register(
    body: RegisterBody,
    avatar?: UploadedImage,
  ): Promise<AuthResponse> {
    const phone = await this.signupTokens.verify(body.signupToken);
    await this.ensureFree({ phone, email: body.email });

    const passwordHash = await this.passwords.hash(body.password);
    const avatarUrl = avatar
      ? await this.cloudinary.uploadAvatar(avatar.buffer)
      : null;

    let user;
    try {
      user = await this.prisma.user.create({
        data: {
          phone,
          email: body.email,
          firstName: body.firstName,
          lastName: body.lastName,
          passwordHash,
          avatarUrl,
          goal: body.goal,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw taken(uniqueFields(error).includes('email') ? 'email' : 'phone');
      }
      throw error;
    }

    return {
      user: toUserResponse(user),
      ...(await this.tokens.issue(user.id)),
    };
  }

  /**
   * Log in with phone and password. An unknown number and a wrong password
   * get the same 401 and take as long, so the answer doesn't reveal accounts.
   */
  async login(phone: string, password: string): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({ where: { phone } });
    const ok = await this.passwords.verify(password, user?.passwordHash);
    if (!user || !ok) throw new UnauthorizedException(LOGIN_FAILED_MESSAGE);
    return {
      user: toUserResponse(user),
      ...(await this.tokens.issue(user.id)),
    };
  }

  /** 401 "Incorrect code." unless it is the code; shared with password reset. */
  checkCode(code: string): void {
    if (!this.codeMatches(code)) {
      throw new UnauthorizedException(INCORRECT_CODE_MESSAGE);
    }
  }

  private codeMatches(code: string): boolean {
    const expected = Buffer.from(this.config.getOrThrow<string>('OTP_CODE'));
    const given = Buffer.from(code);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  /** 409 naming the field if the phone (checked first) or email has an account. */
  private async ensureFree(where: {
    phone: string;
    email?: string;
  }): Promise<void> {
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          { phone: where.phone },
          ...(where.email ? [{ email: where.email }] : []),
        ],
      },
      select: { phone: true, email: true },
    });
    if (!existing) return;
    throw taken(existing.phone === where.phone ? 'phone' : 'email');
  }
}
