import { z } from 'zod';
import { clientIdSchema } from '../wallets/wallets.schemas.js';

/** How many payments to pay now, from the next unpaid one. */
const countSchema = z
  .number({ error: 'Choose between 1 and 3 payments.' })
  .int('Choose between 1 and 3 payments.')
  .min(1, 'Choose between 1 and 3 payments.')
  .max(3, 'Choose between 1 and 3 payments.');

/** JSON body of POST /me/conversations/:id/order and POST /me/orders/:id/payments. */
export const payPaymentsSchema = z.object({
  clientId: clientIdSchema,
  count: countSchema,
});

export type PayPaymentsBody = z.infer<typeof payPaymentsSchema>;

/** JSON body of POST /me/orders/:id/confirm. */
export const confirmOrderSchema = z.object({ clientId: clientIdSchema });

export type ConfirmOrderBody = z.infer<typeof confirmOrderSchema>;
