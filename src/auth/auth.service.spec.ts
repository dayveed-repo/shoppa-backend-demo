import {
  ConflictException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  createFakePrisma,
  type FakePrisma,
} from '../../test/support/fake-prisma.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { UploadedImage } from '../uploads/image-file.pipe.js';
import type { CloudinaryService } from '../uploads/cloudinary.service.js';
import type { RegisterBody } from './auth.schemas.js';
import {
  AuthService,
  EMAIL_TAKEN_MESSAGE,
  INCORRECT_CODE_MESSAGE,
  LOGIN_FAILED_MESSAGE,
  PHONE_TAKEN_MESSAGE,
} from './auth.service.js';
import { PasswordService } from './password.service.js';
import { SignupTokenService } from './signup-token.service.js';
import { TokenService } from './token.service.js';

const PHONE = '+2348031234567';
const AVATAR_URL = 'https://res.cloudinary.com/demo/shoppa/avatars/a.png';

let prisma: FakePrisma;
let service: AuthService;
let signupTokens: SignupTokenService;
let tokens: TokenService;
let uploadAvatar: ReturnType<typeof vi.fn>;

beforeEach(() => {
  prisma = createFakePrisma();
  const config = new ConfigService({
    OTP_CODE: '123456',
    JWT_SIGNUP_SECRET: 'signup-secret-signup-secret-signup-secret',
    JWT_ACCESS_SECRET: 'access-secret-access-secret-access-secret',
  });
  const jwt = new JwtService({});
  const db = prisma as unknown as PrismaService;
  signupTokens = new SignupTokenService(jwt, config);
  tokens = new TokenService(jwt, config, db);
  uploadAvatar = vi.fn().mockResolvedValue(AVATAR_URL);
  service = new AuthService(
    db,
    config,
    signupTokens,
    new PasswordService(),
    tokens,
    { uploadAvatar } as unknown as CloudinaryService,
  );
});

const body = async (
  overrides: Partial<RegisterBody> = {},
): Promise<RegisterBody> => ({
  signupToken: await signupTokens.issue(PHONE),
  firstName: 'Ada',
  lastName: 'Obi',
  email: 'ada@mail.com',
  password: 'Password1',
  goal: 'BUY',
  ...overrides,
});

const photo = { buffer: Buffer.from('png') } as UploadedImage;

describe('requestCode', () => {
  it('returns the resend timer for a free number', async () => {
    await expect(service.requestCode(PHONE)).resolves.toEqual({
      expiresInSeconds: 30,
    });
  });

  it('refuses a number that already has an account (409 naming phone)', async () => {
    await service.register(await body());
    const error = await service.requestCode(PHONE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      message: PHONE_TAKEN_MESSAGE,
      fields: { phone: PHONE_TAKEN_MESSAGE },
    });
  });
});

describe('verifyCode', () => {
  it('returns a sign-up pass for this phone when the code is right', async () => {
    const { signupToken } = await service.verifyCode(PHONE, '123456');
    await expect(signupTokens.verify(signupToken)).resolves.toBe(PHONE);
  });

  it.each(['654321', '12345', '1234567'])(
    'refuses code %j with 401 "Incorrect code."',
    async (code) => {
      await expect(service.verifyCode(PHONE, code)).rejects.toThrow(
        new UnauthorizedException(INCORRECT_CODE_MESSAGE),
      );
    },
  );

  it('refuses when the number was registered after the code was sent', async () => {
    await service.register(await body());
    await expect(service.verifyCode(PHONE, '123456')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe('register', () => {
  it('creates the user for the verified phone, hashes the password and signs them in', async () => {
    const result = await service.register(await body(), photo);

    expect(result.user).toMatchObject({
      phone: PHONE,
      email: 'ada@mail.com',
      firstName: 'Ada',
      lastName: 'Obi',
      avatarUrl: AVATAR_URL,
      goal: 'BUY',
    });
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(prisma.users[0].passwordHash).toMatch(/^\$argon2id\$/);
    await expect(tokens.verifyAccess(result.accessToken)).resolves.toBe(
      result.user.id,
    );
    expect(prisma.refreshTokens).toHaveLength(1);
  });

  it('works without a photo and uploads nothing', async () => {
    const { user } = await service.register(await body());
    expect(user.avatarUrl).toBeNull();
    expect(uploadAvatar).not.toHaveBeenCalled();
  });

  it('refuses a bad or expired sign-up pass', async () => {
    await expect(
      service.register(await body({ signupToken: 'nope' })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.users).toHaveLength(0);
  });

  it('refuses a taken email with 409 naming email, before uploading the photo', async () => {
    await service.register(await body());
    const other = await body({ email: 'ada@mail.com' });
    other.signupToken = await signupTokens.issue('+2348039999999');

    const error = await service.register(other, photo).catch((e: unknown) => e);
    expect((error as ConflictException).getResponse()).toMatchObject({
      statusCode: 409,
      message: EMAIL_TAKEN_MESSAGE,
      fields: { email: EMAIL_TAKEN_MESSAGE },
    });
    expect(uploadAvatar).not.toHaveBeenCalled();
  });

  it('turns a clash that sneaks past the check into the same 409', async () => {
    const findFirst = vi
      .spyOn(prisma.user, 'findFirst')
      .mockResolvedValue(null);
    await service.register(await body());
    const other = await body();
    other.signupToken = await signupTokens.issue('+2348039999999');
    await expect(service.register(other)).rejects.toThrow(EMAIL_TAKEN_MESSAGE);
    findFirst.mockRestore();
  });

  it('creates nothing when the photo upload fails', async () => {
    uploadAvatar.mockRejectedValue(new ServiceUnavailableException('down'));
    await expect(service.register(await body(), photo)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(prisma.users).toHaveLength(0);
  });
});

describe('login', () => {
  beforeEach(async () => {
    await service.register(await body());
  });

  it('signs in with the right phone and password', async () => {
    const result = await service.login(PHONE, 'Password1');
    expect(result.user.phone).toBe(PHONE);
    await expect(tokens.verifyAccess(result.accessToken)).resolves.toBe(
      result.user.id,
    );
  });

  // Real password checks (argon2): more than the default 5 seconds when the
  // whole suite runs at once.
  it('answers a wrong password and an unknown number the same way', async () => {
    const wrongPassword = await service
      .login(PHONE, 'Password2')
      .catch((e: unknown) => e);
    const unknownPhone = await service
      .login('+2348039999999', 'Password1')
      .catch((e: unknown) => e);
    expect(wrongPassword).toEqual(
      new UnauthorizedException(LOGIN_FAILED_MESSAGE),
    );
    expect(unknownPhone).toEqual(
      new UnauthorizedException(LOGIN_FAILED_MESSAGE),
    );
  }, 15_000);
});
