// Fixed config for unit tests, so they never depend on the developer's .env
// (and never reach a real database or Cloudinary). Values set here win over
// .env, because dotenv doesn't overwrite variables that are already set.
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://unit:unit@localhost:5432/unused',
  JWT_ACCESS_SECRET: 'access-secret-access-secret-access-secret',
  JWT_SIGNUP_SECRET: 'signup-secret-signup-secret-signup-secret',
  OTP_CODE: '123456',
  CLOUDINARY_URL: 'cloudinary://key:secret@demo-cloud',
  WALLET_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
});
