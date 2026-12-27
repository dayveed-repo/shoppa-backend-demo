import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '../generated/prisma/client.js';

/** Field names a unique-constraint error names, wherever Prisma put them. */
export function uniqueFields(
  error: Prisma.PrismaClientKnownRequestError,
): string[] {
  const meta = (error.meta ?? {}) as Record<string, unknown>;
  const target = meta.target;
  if (Array.isArray(target)) return target.map(String);
  if (typeof target === 'string') return [target];
  const cause = (meta.driverAdapterError as { cause?: unknown } | undefined)
    ?.cause as { constraint?: { fields?: unknown } } | undefined;
  const fields = cause?.constraint?.fields;
  return Array.isArray(fields) ? fields.map(String) : [];
}

/** Turns a known Prisma error into the HTTP error a client can act on, or `undefined`. */
export function toHttpException(
  error: Prisma.PrismaClientKnownRequestError,
): HttpException | undefined {
  switch (error.code) {
    case 'P2002': {
      const fields = uniqueFields(error);
      const message =
        fields.length === 1
          ? `That ${fields[0]} is already in use.`
          : 'That value is already in use.';
      return new ConflictException(message);
    }
    case 'P2025':
      return new NotFoundException('Not found.');
    default:
      return undefined;
  }
}

/**
 * Maps unique-constraint (P2002) to 409 and record-not-found (P2025) to 404.
 * Any other Prisma error goes to Nest's default handling (a logged 500), so
 * database details never reach the client.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter
  extends BaseExceptionFilter
  implements ExceptionFilter
{
  override catch(
    error: Prisma.PrismaClientKnownRequestError,
    host: ArgumentsHost,
  ): void {
    super.catch(toHttpException(error) ?? error, host);
  }
}
