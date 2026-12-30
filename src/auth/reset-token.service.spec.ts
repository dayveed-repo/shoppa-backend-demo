import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  RESET_EXPIRED_MESSAGE,
  RESET_TOKEN_TTL_SECONDS,
  ResetTokenService,
} from './reset-token.service.js';
import { SignupTokenService } from './signup-token.service.js';
import { TokenService } from './token.service.js';

const ACCESS_SECRET = 'access-secret-access-secret-access-secret';
const SIGNUP_SECRET = 'signup-secret-signup-secret-signup-secret';
const jwt = new JwtService({});
const config = new ConfigService({
  JWT_ACCESS_SECRET: ACCESS_SECRET,
  JWT_SIGNUP_SECRET: SIGNUP_SECRET,
});
const expired = new UnauthorizedException(RESET_EXPIRED_MESSAGE);

function setup(passwordChangedAt: Date | null = null, exists = true) {
  const findUnique = vi
    .fn()
    .mockResolvedValue(exists ? { passwordChangedAt } : null);
  const prisma = { user: { findUnique } } as unknown as PrismaService;
  return {
    service: new ResetTokenService(jwt, config, prisma),
    tokens: new TokenService(jwt, config, prisma),
    findUnique,
  };
}

describe('ResetTokenService', () => {
  afterEach(() => vi.useRealTimers());

  it('round-trips a pass for the user who verified', async () => {
    const { service } = setup();
    vi.useFakeTimers({ now: new Date('2026-12-30T10:00:00.000Z') });
    const token = await service.issue('u1');
    await expect(service.verify(token, 'u1')).resolves.toEqual({
      userId: 'u1',
      issuedAt: Date.parse('2026-12-30T10:00:00.000Z'),
    });
  });

  it('lasts 30 minutes', async () => {
    const token = await setup().service.issue('u1');
    const { iat, exp } = jwt.decode<{ iat: number; exp: number }>(token);
    expect(exp - iat).toBe(RESET_TOKEN_TTL_SECONDS);
    expect(RESET_TOKEN_TTL_SECONDS).toBe(1800);
  });

  it('is signed with the access secret under its own audience', async () => {
    const token = await setup().service.issue('u1');
    const payload = await jwt.verifyAsync<{ aud: string; sub: string }>(token, {
      secret: ACCESS_SECRET,
    });
    expect(payload).toMatchObject({ aud: 'shoppa:password-reset', sub: 'u1' });
  });

  it('refuses another user’s pass', async () => {
    const { service } = setup();
    const token = await service.issue('u2');
    await expect(service.verify(token, 'u1')).rejects.toThrow(expired);
  });

  it('refuses an access token used as a pass', async () => {
    const { service, tokens } = setup();
    const issue = (
      tokens as unknown as { signAccess(id: string): Promise<string> }
    ).signAccess;
    const access = await issue.call(tokens, 'u1');
    await expect(service.verify(access, 'u1')).rejects.toThrow(expired);
  });

  it('is refused as an access token', async () => {
    const { service, tokens } = setup();
    const pass = await service.issue('u1');
    await expect(tokens.verifyAccess(pass)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses a sign-up pass', async () => {
    const { service } = setup();
    const signup = await new SignupTokenService(jwt, config).issue('u1');
    await expect(service.verify(signup, 'u1')).rejects.toThrow(expired);
  });

  it('refuses a pass signed with another secret', async () => {
    const forged = await jwt.signAsync(
      { issuedAtMs: Date.now() },
      {
        secret: 'another-secret-another-secret-another',
        subject: 'u1',
        audience: 'shoppa:password-reset',
        expiresIn: 60,
      },
    );
    await expect(setup().service.verify(forged, 'u1')).rejects.toThrow(expired);
  });

  it('refuses an expired pass', async () => {
    const { service } = setup();
    vi.useFakeTimers({ now: new Date('2026-12-30T10:00:00.000Z') });
    const token = await service.issue('u1');
    vi.setSystemTime(new Date('2026-12-30T10:30:01.000Z'));
    await expect(service.verify(token, 'u1')).rejects.toThrow(expired);
  });

  it('refuses a pass issued before the last password change (used once)', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T10:00:00.000Z') });
    const token = await setup().service.issue('u1');
    const { service } = setup(new Date('2026-12-30T10:00:05.000Z'));
    await expect(service.verify(token, 'u1')).rejects.toThrow(expired);
  });

  it('accepts a pass issued after an earlier change', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T10:00:00.000Z') });
    const { service } = setup(new Date('2026-12-29T09:00:00.000Z'));
    const token = await service.issue('u1');
    await expect(service.verify(token, 'u1')).resolves.toMatchObject({
      userId: 'u1',
    });
  });

  it('refuses a pass for a deleted account', async () => {
    const { service } = setup(null, false);
    const token = await service.issue('u1');
    await expect(service.verify(token, 'u1')).rejects.toThrow(expired);
  });
});
