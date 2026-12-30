import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator.js';
import { pagingQuerySchema, type PagingQuery } from '../common/paging.js';
import type { AddressPage, AddressResponse } from './address.response.js';
import {
  createAddressSchema,
  type CreateAddressBody,
} from './addresses.schemas.js';
import { AddressesService } from './addresses.service.js';

/** The signed-in user's saved delivery addresses (prompts/08-addresses.md). */
@Controller('me/addresses')
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: pagingQuerySchema }) query: PagingQuery,
  ): Promise<AddressPage> {
    return this.addresses.list(user.id, query);
  }

  @Post()
  async add(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createAddressSchema }) body: CreateAddressBody,
  ): Promise<{ address: AddressResponse }> {
    return { address: await this.addresses.add(user.id, body) };
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<void> {
    return this.addresses.remove(user.id, id);
  }
}
