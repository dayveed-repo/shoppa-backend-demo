import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { CloudinaryService } from '../uploads/cloudinary.service.js';
import type { UploadedImage } from '../uploads/image-file.pipe.js';
import { updateProfileSchema } from './users.schemas.js';
import { NOTHING_TO_SAVE_MESSAGE, UsersService } from './users.service.js';

const row = {
  id: 'u1',
  firstName: 'Ada',
  lastName: 'Obi',
  email: 'ada@mail.com',
  phone: '+2348031234567',
  passwordHash: '$argon2id$secret',
  avatarUrl: null as string | null,
  goal: 'BUY',
  createdAt: new Date('2026-12-28T00:00:00Z'),
  updatedAt: new Date('2026-12-28T00:00:00Z'),
};

const AVATAR_URL = 'https://res.cloudinary.com/demo/shoppa/avatars/new.png';
const photo = { buffer: Buffer.from('png') } as UploadedImage;

function setup(user: typeof row | null = row) {
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue(user),
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi
        .fn()
        .mockImplementation(({ data }: { data: object }) =>
          Promise.resolve({ ...row, ...data }),
        ),
    },
  };
  const cloudinary = { uploadAvatar: vi.fn().mockResolvedValue(AVATAR_URL) };
  const service = new UsersService(
    prisma as unknown as PrismaService,
    cloudinary as unknown as CloudinaryService,
  );
  return { service, prisma, cloudinary };
}

/** The body as the route's schema hands it over: trimmed and lowercased. */
const body = (raw: object) => updateProfileSchema.parse(raw);

describe('UsersService.findMe', () => {
  it('returns the user without the hash', async () => {
    await expect(setup().service.findMe('u1')).resolves.toEqual({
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
    await expect(setup(null).service.findMe('u1')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

describe('updateProfileSchema', () => {
  it('trims names and trims and lowercases the email', () => {
    expect(
      body({
        firstName: '  Adaeze ',
        lastName: ' Obi ',
        email: ' Ada@Mail.COM ',
      }),
    ).toEqual({ firstName: 'Adaeze', lastName: 'Obi', email: 'ada@mail.com' });
  });

  it('allows any field to be left out', () => {
    expect(body({})).toEqual({});
  });

  it.each([
    [{ firstName: '   ' }, 'Enter your first name.'],
    [{ lastName: '' }, 'Enter your last name.'],
    [{ email: 'not-an-email' }, 'Enter a valid email address.'],
    [
      { firstName: 'a'.repeat(51) },
      'Your first name can be at most 50 characters.',
    ],
  ])('refuses %j', (raw, message) => {
    const result = updateProfileSchema.safeParse(raw);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe(message);
  });

  it('ignores a phone number, which can not be changed', () => {
    expect(body({ phone: '+2348000000000', firstName: 'Ada' })).toEqual({
      firstName: 'Ada',
    });
  });
});

describe('UsersService.updateMe', () => {
  it('saves only the fields that were sent', async () => {
    const { service, prisma } = setup();
    const user = await service.updateMe('u1', body({ firstName: ' Adaeze ' }));
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { firstName: 'Adaeze' },
    });
    expect(user.firstName).toBe('Adaeze');
    expect(user).not.toHaveProperty('passwordHash');
  });

  it('saves every field together', async () => {
    const { service, prisma } = setup();
    await service.updateMe(
      'u1',
      body({ firstName: 'Adaeze', lastName: 'Okafor', email: 'NEW@mail.com' }),
    );
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({
      firstName: 'Adaeze',
      lastName: 'Okafor',
      email: 'new@mail.com',
    });
  });

  it('does not count the user own email as taken', async () => {
    const { service, prisma } = setup();
    await service.updateMe('u1', body({ email: 'ada@mail.com' }));
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { email: 'ada@mail.com', id: { not: 'u1' } },
      select: { id: true },
    });
    expect(prisma.user.update).toHaveBeenCalled();
  });

  it('refuses a taken email with 409 on the email field, before any upload', async () => {
    const { service, prisma, cloudinary } = setup();
    prisma.user.findFirst.mockResolvedValue({ id: 'u2' });
    const error = await service
      .updateMe('u1', body({ email: 'chioma@mail.com' }), photo)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      message: 'This email address already has an account.',
      fields: { email: 'This email address already has an account.' },
    });
    expect(cloudinary.uploadAvatar).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('turns a clash caught by the unique index into the same 409', async () => {
    const { service, prisma } = setup();
    prisma.user.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['email'] },
      }),
    );
    await expect(
      service.updateMe('u1', body({ email: 'chioma@mail.com' })),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses an empty update with 400', async () => {
    const { service, prisma } = setup();
    await expect(service.updateMe('u1', body({}))).rejects.toThrow(
      new BadRequestException(NOTHING_TO_SAVE_MESSAGE),
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('uploads a new photo and saves its link', async () => {
    const { service, prisma, cloudinary } = setup();
    const user = await service.updateMe('u1', body({}), photo);
    expect(cloudinary.uploadAvatar).toHaveBeenCalledWith(photo.buffer);
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({
      avatarUrl: AVATAR_URL,
    });
    expect(user.avatarUrl).toBe(AVATAR_URL);
  });

  it('treats a deleted account as signed out (401)', async () => {
    const { service, prisma } = setup();
    prisma.user.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: 'test',
      }),
    );
    await expect(
      service.updateMe('u1', body({ firstName: 'Ada' })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
