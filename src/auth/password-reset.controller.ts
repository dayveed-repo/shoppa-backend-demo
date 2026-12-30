import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  newPasswordSchema,
  resetCodeSchema,
  type NewPasswordBody,
  type RequestCodeResponse,
  type ResetCodeBody,
  type ResetCodeResponse,
} from './auth.schemas.js';
import { CurrentUser, type AuthUser } from './current-user.decorator.js';
import { PasswordResetService } from './password-reset.service.js';
import type { TokenPair } from './token.service.js';

/** Signed-in routes; the general 60-a-minute limit applies (prompts/07). */
@Controller('me/password')
export class PasswordResetController {
  constructor(private readonly reset: PasswordResetService) {}

  @Post('code')
  @HttpCode(HttpStatus.OK)
  requestCode(): RequestCodeResponse {
    return this.reset.requestCode();
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  verifyCode(
    @CurrentUser() user: AuthUser,
    @Body({ schema: resetCodeSchema }) body: ResetCodeBody,
  ): Promise<ResetCodeResponse> {
    return this.reset.verifyCode(user.id, body.code);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  setPassword(
    @CurrentUser() user: AuthUser,
    @Body({ schema: newPasswordSchema }) body: NewPasswordBody,
  ): Promise<TokenPair> {
    return this.reset.setPassword(user.id, body.resetToken, body.password);
  }
}
