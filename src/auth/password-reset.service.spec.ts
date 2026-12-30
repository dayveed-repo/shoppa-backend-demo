import { UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AuthService } from './auth.service.js';
import { PasswordResetService } from './password-reset.service.js';
import type { PasswordService } from './password.service.js';
import {
  RESET_EXPIRED_MESSAGE,
  type ResetTokenService,
} from './reset-token.service.js';
import type { TokenService } from './token.service.js';

const PAIR = { accessToken: 'new-access', refreshToken: 'new-refresh' };

function setup() {
  const prisma = {
    user: { update: vi.fn().mockReturnValue('update-query') },
    refreshToken: { deleteMany: vi.fn().mockReturnValue('delete-query') },
    $transaction: vi.fn().mockResolvedValue([]),
  };
  const auth = {
    checkCode: vi.fn((code: string) => {
      if (code !== '123456') throw new UnauthorizedException('Incorrect code.');
    }),
  };
  const passwords = { hash: vi.fn().mockResolvedValue('$argon2id$new') };
  const resetTokens = {
    issue: vi.fn().mockResolvedValue('reset-pass'),
    verify: vi.fn().mockResolvedValue({ userId: 'u1', issuedAt: 1 }),
  };
  const tokens = { issue: vi.fn().mockResolvedValue(PAIR) };
  const service = new PasswordResetService(
    prisma as unknown as PrismaService,
    auth as unknown as AuthService,
    passwords as unknown as PasswordService,
    resetTokens as unknown as ResetTokenService,
    tokens as unknown as TokenService,
  );
  return { service, prisma, auth, passwords, resetTokens, tokens };
}

describe('PasswordResetService', () => {
  it('says when the code can be resent', () => {
    expect(setup().service.requestCode()).toEqual({ expiresInSeconds: 30 });
  });

  it('gives a reset pass for the right code', async () => {
    const { service, resetTokens } = setup();
    await expect(service.verifyCode('u1', '123456')).resolves.toEqual({
      resetToken: 'reset-pass',
    });
    expect(resetTokens.issue).toHaveBeenCalledWith('u1');
  });

  it('refuses a wrong code without issuing a pass', async () => {
    const { service, resetTokens } = setup();
    await expect(service.verifyCode('u1', '000000')).rejects.toThrow(
      'Incorrect code.',
    );
    expect(resetTokens.issue).not.toHaveBeenCalled();
  });

  it('saves the new hash and change time, signs out every phone, and issues a new pair', async () => {
    const { service, prisma, passwords, resetTokens, tokens } = setup();
    vi.useFakeTimers({ now: new Date('2026-12-30T10:00:00.000Z') });
    try {
      await expect(
        service.setPassword('u1', 'reset-pass', 'NewPassword1'),
      ).resolves.toEqual(PAIR);
    } finally {
      vi.useRealTimers();
    }
    expect(resetTokens.verify).toHaveBeenCalledWith('reset-pass', 'u1');
    expect(passwords.hash).toHaveBeenCalledWith('NewPassword1');
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: {
        passwordHash: '$argon2id$new',
        passwordChangedAt: new Date('2026-12-30T10:00:00.000Z'),
      },
    });
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
    });
    expect(prisma.$transaction).toHaveBeenCalledWith([
      'update-query',
      'delete-query',
    ]);
    // The new pair comes after the old tokens are gone, so it survives.
    expect(tokens.issue.mock.invocationCallOrder[0]).toBeGreaterThan(
      prisma.$transaction.mock.invocationCallOrder[0],
    );
  });

  it('changes nothing when the pass is refused', async () => {
    const { service, prisma, resetTokens, tokens } = setup();
    resetTokens.verify.mockRejectedValue(
      new UnauthorizedException(RESET_EXPIRED_MESSAGE),
    );
    await expect(
      service.setPassword('u1', 'used-pass', 'NewPassword1'),
    ).rejects.toThrow(RESET_EXPIRED_MESSAGE);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tokens.issue).not.toHaveBeenCalled();
  });
});
