import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { SessionsController } from './sessions.controller.js';
import { AccountModeController } from './account-mode.controller.js';
import { AccountModeService } from './account-mode.service.js';
import { AuthService } from './auth.service.js';

@Module({
  controllers: [AuthController, SessionsController, AccountModeController],
  providers: [AuthService, AccountModeService],
  exports: [AuthService],
})
export class AuthModule {}
