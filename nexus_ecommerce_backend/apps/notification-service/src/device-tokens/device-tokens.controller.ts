import {
  Body,
  Controller,
  Delete,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { RegisterDeviceTokenDto } from './dto/register-device-token.dto.js';
import {
  DeviceTokensService,
  type RegisteredDeviceToken,
} from './device-tokens.service.js';

const ACCESS_NOTE =
  'Requires privilege NOTIFICATION.MANAGE_PREFERENCE (Buyer, Seller per SRS). The user id always comes from the access token; managing device tokens of another user is not possible on these endpoints. DEPENDENCY: the privilege claim is issued by identity-service, which does not seed NOTIFICATION.MANAGE_PREFERENCE yet (same gap as the preferences API, NEB-74) — until Identity grants it, real tokens receive 403.';

const PRIVACY_NOTE =
  'The raw token is stored encrypted (AES-256-GCM) and is never returned, logged or exposed by any endpoint; only its id and metadata are.';

/**
 * Device token API (NEB-76): register and unregister the caller's push
 * devices. One user may own several devices; one device belongs to exactly
 * one user (registering an existing token transfers it).
 */
@ApiTags('Device Tokens')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('device-tokens')
export class DeviceTokensController {
  constructor(private readonly deviceTokens: DeviceTokensService) {}

  @Post()
  @RequirePrivileges('NOTIFICATION.MANAGE_PREFERENCE')
  @ApiOperation({
    summary: 'Register a push device token',
    description:
      'Registers (or re-registers) an FCM registration token for the authenticated user. Idempotent: re-registering the same token for the same user just refreshes platform/metadata. A token already registered under another user is TRANSFERRED to the caller (the previous user stops receiving pushes on that device). ' +
      PRIVACY_NOTE +
      ' ' +
      ACCESS_NOTE,
  })
  @ApiResponse({
    status: 201,
    description:
      'data: { id, platform, createdAt, inserted, ownershipTransferred }. `inserted` is false when the token already existed; `ownershipTransferred` is true when it moved from another user.',
  })
  @ApiResponse({
    status: 400,
    description:
      'Validation failure (missing/short/oversized token, unsupported platform — allowed: ANDROID, IOS, WEB).',
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description:
      'Token valid but missing privilege NOTIFICATION.MANAGE_PREFERENCE.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: registration is an idempotent upsert on the globally unique token hash. Documented per API convention.',
  })
  @ApiResponse({
    status: 500,
    description:
      'Server misconfiguration: DEVICE_TOKEN_ENCRYPTION_KEY is missing or invalid, so the token cannot be protected at rest and is NOT stored.',
  })
  async register(
    @Req() request: AuthenticatedRequest,
    @Body() body: RegisterDeviceTokenDto,
  ): Promise<RegisteredDeviceToken> {
    return this.deviceTokens.register(request.user.id, {
      token: body.token,
      platform: body.platform,
    });
  }

  @Delete(':id')
  @RequirePrivileges('NOTIFICATION.MANAGE_PREFERENCE')
  @ApiOperation({
    summary: 'Unregister one of my push devices',
    description:
      'Deletes the device token with the given id. Only the caller’s own devices can be unregistered: an unknown id or a device owned by another user both answer 404 (foreign devices are not acknowledged to exist). ' +
      ACCESS_NOTE,
  })
  @ApiParam({
    name: 'id',
    description: 'Device token id (uuid) returned by registration.',
    example: '9f8a7b6c-5d4e-4f30-8a1b-2c3d4e5f6071',
  })
  @ApiResponse({
    status: 200,
    description: 'data: { deleted: true, id }.',
  })
  @ApiResponse({
    status: 400,
    description: 'Id is not a uuid.',
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description:
      'Token valid but missing privilege NOTIFICATION.MANAGE_PREFERENCE.',
  })
  @ApiResponse({
    status: 404,
    description:
      'No device token with this id exists for the authenticated user (code DEVICE_TOKEN_NOT_FOUND).',
  })
  async unregister(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ deleted: true; id: string }> {
    const deleted = await this.deviceTokens.unregister(request.user.id, id);
    if (!deleted) {
      throw new NotFoundException({
        code: 'DEVICE_TOKEN_NOT_FOUND',
        message: 'No device token with this id exists for your account.',
      });
    }
    return { deleted: true, id };
  }
}
