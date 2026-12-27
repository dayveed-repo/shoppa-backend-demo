import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  requestCodeSchema,
  verifyCodeSchema,
  type RequestCodeBody,
  type RequestCodeResponse,
  type VerifyCodeBody,
  type VerifyCodeResponse,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';

/** 5 attempts a minute per IP on code routes (prompts/01-auth.md). */
const SENSITIVE_LIMIT = { default: { limit: 5, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('otp/request')
  @HttpCode(HttpStatus.OK)
  @Throttle(SENSITIVE_LIMIT)
  requestCode(
    @Body({ schema: requestCodeSchema }) body: RequestCodeBody,
  ): Promise<RequestCodeResponse> {
    return this.auth.requestCode(body.phone);
  }

  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle(SENSITIVE_LIMIT)
  verifyCode(
    @Body({ schema: verifyCodeSchema }) body: VerifyCodeBody,
  ): Promise<VerifyCodeResponse> {
    return this.auth.verifyCode(body.phone, body.code);
  }
}
