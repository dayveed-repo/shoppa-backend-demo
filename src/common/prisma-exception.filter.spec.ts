import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { toHttpException } from './prisma-exception.filter.js';

const prismaError = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('db error', {
    code,
    clientVersion: 'test',
    meta,
  });

describe('toHttpException', () => {
  it('maps a unique clash on one field to 409 naming it (target form)', () => {
    const http = toHttpException(prismaError('P2002', { target: ['email'] }));
    expect(http).toBeInstanceOf(ConflictException);
    expect(http?.message).toBe('That email is already in use.');
  });

  it('reads the field from the driver adapter form too', () => {
    const http = toHttpException(
      prismaError('P2002', {
        driverAdapterError: { cause: { constraint: { fields: ['phone'] } } },
      }),
    );
    expect(http?.message).toBe('That phone is already in use.');
  });

  it('falls back to a general 409 when no field is named', () => {
    const http = toHttpException(prismaError('P2002'));
    expect(http).toBeInstanceOf(ConflictException);
    expect(http?.message).toBe('That value is already in use.');
  });

  it('maps record-not-found to 404', () => {
    expect(toHttpException(prismaError('P2025'))).toBeInstanceOf(
      NotFoundException,
    );
  });

  it('leaves other Prisma errors alone (they become a logged 500)', () => {
    expect(toHttpException(prismaError('P2003'))).toBeUndefined();
  });
});
