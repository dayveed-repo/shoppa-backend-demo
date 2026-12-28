import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import {
  AVATAR_UPLOAD_OPTIONS,
  createAvatarFilePipe,
  type UploadedImage,
} from '../uploads/avatar-file.pipe.js';
import {
  loginSchema,
  refreshTokenSchema,
  registerSchema,
  requestCodeSchema,
  verifyCodeSchema,
  type AuthResponse,
  type LoginBody,
  type RefreshTokenBody,
  type RegisterBody,
  type RequestCodeBody,
  type RequestCodeResponse,
  type VerifyCodeBody,
  type VerifyCodeResponse,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import { CurrentUser, type AuthUser } from './current-user.decorator.js';
import { Public } from './public.decorator.js';
import { TokenService, type TokenPair } from './token.service.js';

/** 5 attempts a minute per IP on code and log-in routes (prompts/01-auth.md). */
const SENSITIVE_LIMIT = { default: { limit: 5, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
  ) {}

  @Public()
  @Post('otp/request')
  @HttpCode(HttpStatus.OK)
  @Throttle(SENSITIVE_LIMIT)
  requestCode(
    @Body({ schema: requestCodeSchema }) body: RequestCodeBody,
  ): Promise<RequestCodeResponse> {
    return this.auth.requestCode(body.phone);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle(SENSITIVE_LIMIT)
  verifyCode(
    @Body({ schema: verifyCodeSchema }) body: VerifyCodeBody,
  ): Promise<VerifyCodeResponse> {
    return this.auth.verifyCode(body.phone, body.code);
  }

  /** Multipart: text fields plus an optional `avatar` file (PNG or JPEG, 5 MB). */
  @Public()
  @Post('register')
  @UseInterceptors(FileInterceptor('avatar', AVATAR_UPLOAD_OPTIONS))
  register(
    @Body({ schema: registerSchema }) body: RegisterBody,
    @UploadedFile(createAvatarFilePipe()) avatar?: UploadedImage,
  ): Promise<AuthResponse> {
    return this.auth.register(body, avatar);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle(SENSITIVE_LIMIT)
  login(@Body({ schema: loginSchema }) body: LoginBody): Promise<AuthResponse> {
    return this.auth.login(body.phone, body.password);
  }

  /** New token pair for a refresh token; the old refresh token stops working. */
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body({ schema: refreshTokenSchema }) body: RefreshTokenBody,
  ): Promise<TokenPair> {
    return this.tokens.rotate(body.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(
    @CurrentUser() user: AuthUser,
    @Body({ schema: refreshTokenSchema }) body: RefreshTokenBody,
  ): Promise<void> {
    return this.tokens.revoke(user.id, body.refreshToken);
  }
}
