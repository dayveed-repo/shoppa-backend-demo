import { ConfigService } from '@nestjs/config';
import { AccountNumberCipher, newAccountNumber } from './account-number.js';

const keyOf = (fill: number) => Buffer.alloc(32, fill).toString('base64');
const cipherWith = (key: string) =>
  new AccountNumberCipher(new ConfigService({ WALLET_ENCRYPTION_KEY: key }));

describe('newAccountNumber', () => {
  it('is 10 digits starting with 99', () => {
    for (let i = 0; i < 50; i++) {
      expect(newAccountNumber()).toMatch(/^99\d{8}$/);
    }
  });
});

describe('AccountNumberCipher', () => {
  const cipher = cipherWith(keyOf(7));

  it('decrypts what it encrypted', () => {
    const stored = cipher.encrypt('9912345678');
    expect(cipher.decrypt(stored)).toBe('9912345678');
  });

  it('never stores the number in the clear, and differs each time', () => {
    const a = cipher.encrypt('9912345678');
    const b = cipher.encrypt('9912345678');
    expect(a).not.toContain('9912345678');
    expect(a).not.toBe(b);
    expect(a.split(':')).toHaveLength(3);
  });

  it('refuses a changed value instead of giving a wrong number', () => {
    const [iv, tag, data] = cipher.encrypt('9912345678').split(':');
    const flipped = Buffer.from(data, 'base64');
    flipped[0] ^= 1;
    expect(() =>
      cipher.decrypt([iv, tag, flipped.toString('base64')].join(':')),
    ).toThrow();
  });

  it('refuses a value encrypted with another key', () => {
    const stored = cipherWith(keyOf(9)).encrypt('9912345678');
    expect(() => cipher.decrypt(stored)).toThrow();
  });

  it('refuses a value in the wrong shape', () => {
    expect(() => cipher.decrypt('not-encrypted')).toThrow(
      'Malformed account number.',
    );
  });

  it('hashes the same number the same way, and another differently', () => {
    expect(cipher.hash('9912345678')).toBe(cipher.hash('9912345678'));
    expect(cipher.hash('9912345678')).not.toBe(cipher.hash('9912345679'));
    expect(cipher.hash('9912345678')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('hashes with a key of its own, not the plain number', () => {
    expect(cipher.hash('9912345678')).not.toBe(
      cipherWith(keyOf(9)).hash('9912345678'),
    );
  });
});
