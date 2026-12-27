import { validateEnv } from './env.schema.js';

const valid = { DATABASE_URL: 'postgresql://u:p@localhost:5432/shoppa' };

describe('validateEnv', () => {
  it('accepts a minimal config and fills defaults', () => {
    expect(validateEnv(valid)).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: valid.DATABASE_URL,
    });
  });

  it('turns PORT from a string into a number', () => {
    expect(validateEnv({ ...valid, PORT: '4000' }).PORT).toBe(4000);
  });

  it('refuses a missing DATABASE_URL', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });

  it('refuses a DATABASE_URL that is not Postgres', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mysql://x' })).toThrow(
      /postgresql:\/\//,
    );
  });

  it('never puts the bad value in the error', () => {
    const secret = 'mysql://admin:hunter2@db';
    expect(() => validateEnv({ DATABASE_URL: secret })).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining('hunter2'),
      }),
    );
  });
});
