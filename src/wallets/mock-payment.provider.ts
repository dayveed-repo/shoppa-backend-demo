import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

/** What a top-up asks the payment provider for. Amount in the smallest unit. */
export interface ChargeRequest {
  userId: string;
  amount: number;
  currency: string;
}

/**
 * Takes money from outside Shoppa into a wallet. Only the mock exists: a real
 * gateway would implement this, and the wallet code would not change.
 */
export interface PaymentProvider {
  /** Resolves with the provider's reference, or throws if the charge failed. */
  charge(request: ChargeRequest): Promise<{ reference: string }>;
}

/** Nest injection token for the provider. */
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

/**
 * The demo provider: every charge succeeds straight away. No card, bank or
 * personal details are taken or stored (prompts/06-wallet-payments.md).
 */
@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  charge(_request: ChargeRequest): Promise<{ reference: string }> {
    return Promise.resolve({ reference: `mock_${randomUUID()}` });
  }
}
