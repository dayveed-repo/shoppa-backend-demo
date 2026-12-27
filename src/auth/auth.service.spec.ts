import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  AuthService,
  INCORRECT_CODE_MESSAGE,
  PHONE_TAKEN_MESSAGE,
} from './auth.service.js';
import { SignupTokenService } from './signup-token.service.js';

const PHONE = '+2348031234567';

function setup(existingUser: { id: string } | null = null) {
  const findUnique = vi.fn().mockResolvedValue(existingUser);
  const prisma = { user: { findUnique } } as unknown as PrismaService;
  const config = new ConfigService({
    OTP_CODE: '123456',
    JWT_SIGNUP_SECRET: 'signup-secret-signup-secret-signup-secret',
  });
  const signupTokens = new SignupTokenService(new JwtService({}), config);
  return {
    service: new AuthService(prisma, config, signupTokens),
    signupTokens,
    findUnique,
  };
}

describe('AuthService.requestCode', () => {
  it('returns the resend timer for a free number', async () => {
    const { service, findUnique } = setup();
    await expect(service.requestCode(PHONE)).resolves.toEqual({
      expiresInSeconds: 30,
    });
    expect(findUnique).toHaveBeenCalledWith({
      where: { phone: PHONE },
      select: { id: true },
    });
  });

  it('refuses a number that already has an account (409)', async () => {
    const { service } = setup({ id: 'u1' });
    await expect(service.requestCode(PHONE)).rejects.toThrow(
      new ConflictException(PHONE_TAKEN_MESSAGE),
    );
  });
});

describe('AuthService.verifyCode', () => {
  it('returns a sign-up pass for this phone when the code is right', async () => {
    const { service, signupTokens } = setup();
    const { signupToken } = await service.verifyCode(PHONE, '123456');
    await expect(signupTokens.verify(signupToken)).resolves.toBe(PHONE);
  });

  it.each(['654321', '12345', '1234567'])(
    'refuses code %j with 401 "Incorrect code."',
    async (code) => {
      const { service } = setup();
      await expect(service.verifyCode(PHONE, code)).rejects.toThrow(
        new UnauthorizedException(INCORRECT_CODE_MESSAGE),
      );
    },
  );

  it('refuses when the number was registered after the code was sent', async () => {
    const { service } = setup({ id: 'u1' });
    await expect(service.verifyCode(PHONE, '123456')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('checks the code before touching the database', async () => {
    const { service, findUnique } = setup();
    await service.verifyCode(PHONE, '000000').catch(() => undefined);
    expect(findUnique).not.toHaveBeenCalled();
  });
});
