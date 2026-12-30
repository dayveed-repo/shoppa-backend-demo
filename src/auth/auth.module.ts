import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from '../prisma/prisma.module.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import { AccessTokenGuard } from './access-token.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordResetController } from './password-reset.controller.js';
import { PasswordResetService } from './password-reset.service.js';
import { PasswordService } from './password.service.js';
import { ResetTokenService } from './reset-token.service.js';
import { SignupTokenService } from './signup-token.service.js';
import { TokenService } from './token.service.js';

@Module({
  // No default secret: each token type passes its own secret when signing.
  imports: [JwtModule.register({}), PrismaModule, UploadsModule],
  controllers: [AuthController, PasswordResetController],
  providers: [
    AuthService,
    SignupTokenService,
    ResetTokenService,
    PasswordResetService,
    PasswordService,
    TokenService,
    AccessTokenGuard,
  ],
  // TokenService also checks the chat socket's token.
  exports: [AccessTokenGuard, TokenService],
})
export class AuthModule {}
