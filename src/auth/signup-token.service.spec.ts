import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  SIGNUP_EXPIRED_MESSAGE,
  SIGNUP_TOKEN_TTL_SECONDS,
  SignupTokenService,
} from './signup-token.service.js';

const SECRET = 'signup-secret-signup-secret-signup-secret';
const jwt = new JwtService({});
const make = (secret = SECRET) =>
  new SignupTokenService(jwt, new ConfigService({ JWT_SIGNUP_SECRET: secret }));

describe('SignupTokenService', () => {
  const service = make();

  it('round-trips the verified phone', async () => {
    const token = await service.issue('+2348031234567');
    await expect(service.verify(token)).resolves.toBe('+2348031234567');
  });

  it('lasts 30 minutes', async () => {
    const token = await service.issue('+2348031234567');
    const { iat, exp } = jwt.decode<{ iat: number; exp: number }>(token);
    expect(exp - iat).toBe(SIGNUP_TOKEN_TTL_SECONDS);
    expect(SIGNUP_TOKEN_TTL_SECONDS).toBe(1800);
  });

  it('refuses a pass signed with another secret', async () => {
    const forged = await make('another-secret-another-secret-another').issue(
      '+2348031234567',
    );
    await expect(service.verify(forged)).rejects.toThrow(
      new UnauthorizedException(SIGNUP_EXPIRED_MESSAGE),
    );
  });

  it('refuses a token meant for something else (wrong audience)', async () => {
    const other = await jwt.signAsync(
      {},
      { secret: SECRET, subject: '+2348031234567', audience: 'shoppa:access' },
    );
    await expect(service.verify(other)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses an expired pass', async () => {
    const expired = await jwt.signAsync(
      { exp: Math.floor(Date.now() / 1000) - 1 },
      { secret: SECRET, subject: '+2348031234567', audience: 'shoppa:signup' },
    );
    await expect(service.verify(expired)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses garbage', async () => {
    await expect(service.verify('not.a.jwt')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
