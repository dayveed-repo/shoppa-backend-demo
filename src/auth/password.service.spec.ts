import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hashes with argon2id and never stores the password', async () => {
    const hash = await service.hash('Password1');
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toContain('Password1');
  });

  it('salts: the same password gives different hashes', async () => {
    expect(await service.hash('Password1')).not.toBe(
      await service.hash('Password1'),
    );
  });

  it('verifies the right password and refuses a wrong one', async () => {
    const hash = await service.hash('Password1');
    expect(await service.verify('Password1', hash)).toBe(true);
    expect(await service.verify('Password2', hash)).toBe(false);
  });

  it('returns false with no hash (unknown account)', async () => {
    expect(await service.verify('Password1', null)).toBe(false);
  });

  it('returns false for a malformed stored hash', async () => {
    expect(await service.verify('Password1', 'not-a-hash')).toBe(false);
  });
});
