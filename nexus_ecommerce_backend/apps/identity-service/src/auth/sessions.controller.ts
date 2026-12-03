import {
  Controller,
  Delete,
  Get,
  Ip,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { AuthService } from './auth.service.js';

@ApiTags('Session Management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/sessions')
export class SessionsController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  @RequirePrivileges('PROFILE.VIEW')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({
    summary:
      'List sessions belonging to the authenticated user without exposing token material',
  })
  list(@Req() req: AuthenticatedRequest) {
    return this.auth.listUserSessions(req.user.id, req.user.sessionId);
  }

  @Delete(':sessionId')
  @RequirePrivileges('AUTH.LOGOUT')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({
    summary: 'Revoke one session owned by the authenticated user',
  })
  revoke(
    @Param('sessionId', new ParseUUIDPipe({ version: '4' })) sessionId: string,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.auth.revokeUserSession(
      req.user.id,
      sessionId,
      req.user.sessionId,
      ip,
    );
  }
}
