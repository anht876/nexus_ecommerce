import {
  Body,
  Controller,
  Get,
  Ip,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { AccountModeService } from './account-mode.service.js';
import { SetActiveModeDto } from './dto/active-mode.dto.js';

@ApiTags('Account mode')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/active-mode')
export class AccountModeController {
  constructor(private readonly modes: AccountModeService) {}

  @Get()
  @RequirePrivileges('PROFILE.VIEW')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({
    summary:
      'Return the current session mode and modes allowed by the user roles',
  })
  getCurrent(@Req() req: AuthenticatedRequest) {
    return this.modes.getCurrent(
      req.user.id,
      req.user.sessionId,
      req.user.roles,
      req.user.activeMode,
    );
  }

  @Patch()
  @RequirePrivileges('PROFILE.UPDATE')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({
    summary:
      'Change current session mode to BUYER or SELLER only when that role is assigned',
  })
  setMode(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SetActiveModeDto,
    @Ip() ip: string,
  ) {
    return this.modes.setMode(req.user.id, req.user.sessionId, dto.mode, ip);
  }
}
