import type { PageInfo } from '../common/paging.js';

/** One saved address as the API returns it. */
export interface AddressResponse {
  id: string;
  address: string;
  createdAt: Date;
}

export interface AddressPage extends PageInfo {
  addresses: AddressResponse[];
}

/** The columns read for `AddressResponse`. */
export const ADDRESS_SELECT = {
  id: true,
  address: true,
  createdAt: true,
} as const;
