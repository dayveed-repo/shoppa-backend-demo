import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

/** Lifetime of the pass between verifying the code and registering. */
export const SIGNUP_TOKEN_TTL_SECONDS = 30 * 60;

const AUDIENCE = 'shoppa:signup';

export const SIGNUP_EXPIRED_MESSAGE =
  'Your sign-up session has expired. Verify your phone number again.';

/**
 * Issues and checks the sign-up pass: a JWT signed with its own secret and
 * audience, so an access token can never be used in its place (or the other
 * way round). The phone number in it is the one that was verified.
 */
@Injectable()
export class SignupTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  private get secret(): string {
    return this.config.getOrThrow<string>('JWT_SIGNUP_SECRET');
  }

  issue(phone: string): Promise<string> {
    return this.jwt.signAsync(
      {},
      {
        secret: this.secret,
        subject: phone,
        audience: AUDIENCE,
        expiresIn: SIGNUP_TOKEN_TTL_SECONDS,
      },
    );
  }

  /** Returns the verified phone (E.164), or throws 401 when the pass is bad or expired. */
  async verify(token: string): Promise<string> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub?: string }>(token, {
        secret: this.secret,
        audience: AUDIENCE,
      });
      if (!payload.sub) throw new Error('no subject');
      return payload.sub;
    } catch {
      throw new UnauthorizedException(SIGNUP_EXPIRED_MESSAGE);
    }
  }
}
