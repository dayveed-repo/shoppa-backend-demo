import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';

/**
 * One-way password hashing with argon2id (the library's default cost).
 * A hash can't be turned back into the password; log in compares hashes.
 */
@Injectable()
export class PasswordService {
  /** Compared against when there is no account, so both paths take as long. */
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  /**
   * `true` only when `hash` exists and matches. With no hash (unknown phone)
   * it still runs a full verify, so response time doesn't reveal accounts.
   */
  async verify(
    password: string,
    hash: string | null | undefined,
  ): Promise<boolean> {
    if (!hash) {
      this.dummyHash ??= this.hash('not-a-real-password-1A');
      await argon2.verify(await this.dummyHash, password);
      return false;
    }
    try {
      return await argon2.verify(hash, password);
    } catch {
      // A malformed stored hash counts as a mismatch, never a 500.
      return false;
    }
  }
}
