import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'shoppa:isPublic';

/** Opens a route (or a whole controller) to callers without an access token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
