import { validateEnv } from './env.schema.js';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/shoppa',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_SIGNUP_SECRET: 's'.repeat(32),
  OTP_CODE: '123456',
  CLOUDINARY_URL: 'cloudinary://key:secret@demo-cloud',
  WALLET_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};

describe('validateEnv', () => {
  it('accepts a minimal config and fills defaults', () => {
    expect(validateEnv(valid)).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      ...valid,
    });
  });

  it('turns PORT from a string into a number', () => {
    expect(validateEnv({ ...valid, PORT: '4000' }).PORT).toBe(4000);
  });

  it('refuses a missing DATABASE_URL', () => {
    expect(() => validateEnv({ ...valid, DATABASE_URL: undefined })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('refuses a short sign-up secret', () => {
    expect(() => validateEnv({ ...valid, JWT_SIGNUP_SECRET: 'short' })).toThrow(
      /JWT_SIGNUP_SECRET: must be at least 32 characters/,
    );
  });

  it.each(['12345', '1234567', 'abcdef'])('refuses OTP_CODE %j', (code) => {
    expect(() => validateEnv({ ...valid, OTP_CODE: code })).toThrow(
      /OTP_CODE: must be exactly 6 digits/,
    );
  });

  it('refuses a DATABASE_URL that is not Postgres', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mysql://x' })).toThrow(
      /postgresql:\/\//,
    );
  });

  it('refuses a CLOUDINARY_URL in the wrong shape', () => {
    expect(() =>
      validateEnv({ ...valid, CLOUDINARY_URL: 'https://demo-cloud' }),
    ).toThrow(/CLOUDINARY_URL: must look like cloudinary:\/\//);
  });

  it.each([
    ['too short', Buffer.alloc(16, 7).toString('base64')],
    ['not base64', 'not a key at all, just some words!!'],
    ['empty', ''],
  ])('refuses a WALLET_ENCRYPTION_KEY that is %s', (_why, key) => {
    expect(() => validateEnv({ ...valid, WALLET_ENCRYPTION_KEY: key })).toThrow(
      /WALLET_ENCRYPTION_KEY: must be 32 random bytes in base64/,
    );
  });

  it('never puts the bad value in the error', () => {
    const secret = 'mysql://admin:hunter2@db';
    expect(() => validateEnv({ ...valid, DATABASE_URL: secret })).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining('hunter2'),
      }),
    );
  });
});
