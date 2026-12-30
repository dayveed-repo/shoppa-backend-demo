import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { pageInfo, skipFor, type PagingQuery } from '../common/paging.js';
import { UUID } from '../common/uuid.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ADDRESS_SELECT,
  type AddressPage,
  type AddressResponse,
} from './address.response.js';
import { addressKey, type CreateAddressBody } from './addresses.schemas.js';

export const REPEAT_ADDRESS_MESSAGE = "You've already saved this address.";
export const ADDRESS_NOT_FOUND = 'Address not found.';

/** 409 with the message under the address field, like a taken email. */
const repeatAddress = () =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message: REPEAT_ADDRESS_MESSAGE,
    fields: { address: REPEAT_ADDRESS_MESSAGE },
  });

/**
 * The signed-in user's saved delivery addresses (prompts/08-addresses.md).
 * Every query is scoped to the user, so nobody sees or removes another's.
 */
@Injectable()
export class AddressesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first, page by page. */
  async list(userId: string, paging: PagingQuery): Promise<AddressPage> {
    const where = { userId };
    const [total, addresses] = await this.prisma.$transaction([
      this.prisma.address.count({ where }),
      this.prisma.address.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: skipFor(paging),
        take: paging.limit,
        select: ADDRESS_SELECT,
      }),
    ]);
    return { addresses, ...pageInfo(paging, total) };
  }

  /** Saves a new address; the same one again (any case or spacing) is a 409. */
  async add(userId: string, body: CreateAddressBody): Promise<AddressResponse> {
    try {
      return await this.prisma.address.create({
        data: {
          userId,
          address: body.address,
          addressKey: addressKey(body.address),
        },
        select: ADDRESS_SELECT,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw repeatAddress();
      }
      throw error;
    }
  }

  /** Deletes one of the user's addresses; posts keep their own copy. */
  async remove(userId: string, id: string): Promise<void> {
    if (!UUID.test(id)) throw new NotFoundException(ADDRESS_NOT_FOUND);
    const { count } = await this.prisma.address.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw new NotFoundException(ADDRESS_NOT_FOUND);
  }
}
