import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { SignupTokenService } from './signup-token.service.js';

@Module({
  // No default secret: each token type passes its own secret when signing.
  imports: [JwtModule.register({}), PrismaModule],
  controllers: [AuthController],
  providers: [AuthService, SignupTokenService, PasswordService],
})
export class AuthModule {}
