import { UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from './users.service.js';

const row = {
  id: 'u1',
  firstName: 'Ada',
  lastName: 'Obi',
  email: 'ada@mail.com',
  phone: '+2348031234567',
  passwordHash: '$argon2id$secret',
  avatarUrl: null,
  goal: 'BUY',
  createdAt: new Date('2026-12-28T00:00:00Z'),
  updatedAt: new Date('2026-12-28T00:00:00Z'),
};

const withUser = (user: typeof row | null) =>
  new UsersService({
    user: { findUnique: vi.fn().mockResolvedValue(user) },
  } as unknown as PrismaService);

describe('UsersService.findMe', () => {
  it('returns the user without the hash', async () => {
    await expect(withUser(row).findMe('u1')).resolves.toEqual({
      id: 'u1',
      firstName: 'Ada',
      lastName: 'Obi',
      email: 'ada@mail.com',
      phone: '+2348031234567',
      avatarUrl: null,
      goal: 'BUY',
      createdAt: '2026-12-28T00:00:00.000Z',
    });
  });

  it('treats a deleted account as signed out (401)', async () => {
    await expect(withUser(null).findMe('u1')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
