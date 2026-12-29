import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  randomInt,
} from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** The fictional bank every demo account number belongs to. */
export const DEMO_BANK_NAME = 'Shoppa Demo';

/**
 * A made-up 10-digit number starting with 99 (real Nigerian account numbers
 * are 10 digits too). Never a real account: nothing can be paid into it.
 */
export function newAccountNumber(): string {
  return `99${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;
}

/**
 * Encrypts wallet account numbers with AES-256-GCM, and hashes them so the
 * database can keep them unique without decrypting anything.
 *
 * Stored form: `iv:tag:ciphertext`, each part base64. GCM's tag means a
 * changed or swapped value fails to decrypt instead of giving a wrong number.
 * The encryption key and the hash key are both derived from
 * `WALLET_ENCRYPTION_KEY`, so neither is used for two jobs.
 */
@Injectable()
export class AccountNumberCipher {
  private readonly encryptionKey: Buffer;
  private readonly hashKey: Buffer;

  constructor(config: ConfigService) {
    const master = Buffer.from(
      config.getOrThrow<string>('WALLET_ENCRYPTION_KEY'),
      'base64',
    );
    this.encryptionKey = derive(master, 'shoppa wallet account encrypt');
    this.hashKey = derive(master, 'shoppa wallet account hash');
  }

  encrypt(accountNumber: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const ciphertext = Buffer.concat([
      cipher.update(accountNumber, 'utf8'),
      cipher.final(),
    ]);
    return [iv, cipher.getAuthTag(), ciphertext]
      .map((part) => part.toString('base64'))
      .join(':');
  }

  /** Throws if the value was changed or was encrypted with another key. */
  decrypt(stored: string): string {
    const parts = stored.split(':');
    if (parts.length !== 3) throw new Error('Malformed account number.');
    const [iv, tag, ciphertext] = parts.map((p) => Buffer.from(p, 'base64'));
    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString('utf8');
  }

  /** HMAC-SHA256, hex. The same number always gives the same hash. */
  hash(accountNumber: string): string {
    return createHmac('sha256', this.hashKey)
      .update(accountNumber)
      .digest('hex');
  }
}

function derive(master: Buffer, purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), purpose, 32));
}
