import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  ADDRESS_NOT_FOUND,
  AddressesService,
  REPEAT_ADDRESS_MESSAGE,
} from './addresses.service.js';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

describe('AddressesService', () => {
  let prisma: FakePrisma;
  let service: AddressesService;
  let ada: string;
  let ben: string;

  const person = async (phone: string, email: string) =>
    (
      await prisma.user.create({
        data: {
          firstName: 'Ada',
          lastName: 'Obi',
          phone,
          email,
          passwordHash: 'hash',
          avatarUrl: null,
        },
      })
    ).id;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-30T10:00:00Z'));
    prisma = createFakePrisma();
    service = new AddressesService(prisma as unknown as PrismaService);
    ada = await person('+2348031111111', 'ada@example.com');
    ben = await person('+2348032222222', 'ben@example.com');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Saves addresses one minute apart, oldest first. */
  const save = async (userId: string, ...texts: string[]) => {
    const saved = [];
    for (const address of texts) {
      saved.push(await service.add(userId, { address }));
      vi.advanceTimersByTime(60_000);
    }
    return saved;
  };

  it('saves an address and returns id, text and time only', async () => {
    const address = await service.add(ada, { address: '12 Allen Avenue' });
    expect(address).toEqual({
      id: expect.any(String),
      address: '12 Allen Avenue',
      createdAt: new Date('2026-12-30T10:00:00Z'),
    });
  });

  it('refuses the same address again, ignoring case and spacing', async () => {
    await service.add(ada, { address: '12 Allen Avenue' });
    const repeat = service.add(ada, { address: '12 ALLEN avenue' });
    await expect(repeat).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.add(ada, { address: '12  allen Avenue' }),
    ).rejects.toMatchObject({
      response: {
        message: REPEAT_ADDRESS_MESSAGE,
        fields: { address: REPEAT_ADDRESS_MESSAGE },
      },
    });
  });

  it('lets two people save the same address', async () => {
    await service.add(ada, { address: '12 Allen Avenue' });
    await expect(
      service.add(ben, { address: '12 Allen Avenue' }),
    ).resolves.toMatchObject({ address: '12 Allen Avenue' });
  });

  it('lists only my addresses, newest first, page by page', async () => {
    await save(ada, 'First address', 'Second address', 'Third address');
    await save(ben, 'Ben address');

    const first = await service.list(ada, { page: 1, limit: 2 });
    expect(first.addresses.map((a) => a.address)).toEqual([
      'Third address',
      'Second address',
    ]);
    expect(first).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });

    const second = await service.list(ada, { page: 2, limit: 2 });
    expect(second.addresses.map((a) => a.address)).toEqual(['First address']);
  });

  it('returns an empty page when nothing is saved', async () => {
    await expect(service.list(ada, { page: 1, limit: 20 })).resolves.toEqual({
      addresses: [],
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
    });
  });

  it('removes my address, and it can be saved again afterwards', async () => {
    const [address] = await save(ada, '12 Allen Avenue');
    await service.remove(ada, address.id);
    expect((await service.list(ada, { page: 1, limit: 20 })).total).toBe(0);
    await expect(
      service.add(ada, { address: '12 Allen Avenue' }),
    ).resolves.toMatchObject({ address: '12 Allen Avenue' });
  });

  it('answers 404 for someone else’s address and leaves it alone', async () => {
    const [bens] = await save(ben, '5 Bode Thomas Street');
    await expect(service.remove(ada, bens.id)).rejects.toThrow(
      new NotFoundException(ADDRESS_NOT_FOUND),
    );
    expect((await service.list(ben, { page: 1, limit: 20 })).total).toBe(1);
  });

  it('answers 404 for a missing id or one that is not a UUID', async () => {
    await expect(service.remove(ada, MISSING_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.remove(ada, 'not-an-id')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
