import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { UpdatePreferencesDto } from './dto/update-preferences.dto.js';
import {
  PreferencesService,
  type PreferencesView,
} from './preferences.service.js';

const ACCESS_NOTE =
  'Requires privilege NOTIFICATION.MANAGE_PREFERENCE (Buyer, Seller). The user id always comes from the access token; managing preferences of another user is not possible on this endpoint.';

const MANDATORY_NOTE =
  'ORDER and PAYMENT are transactional types: while TRANSACTIONAL_NOTIFICATION_MANDATORY=true they are always delivered and cannot be disabled. A PUT that tries to disable them is rejected with 400 code MANDATORY_PREFERENCE_NOT_DISABLEABLE and saves nothing (atomic all-or-nothing).';

/**
 * Notification preference API (NEB-74). GET also lazily materializes the
 * default matrix for users whose UserRegistered event has not been consumed
 * (the business consumer is disabled by default, NEB-71).
 */
@ApiTags('Notification Preferences')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('notification-preferences')
export class PreferencesController {
  constructor(private readonly preferences: PreferencesService) {}

  @Get()
  @RequirePrivileges('NOTIFICATION.MANAGE_PREFERENCE')
  @ApiOperation({
    summary: 'View my notification preferences',
    description:
      'Returns the full (type x channel) matrix for the authenticated user, each item flagged with mandatory when it cannot be disabled, plus the current global channel switches. Missing defaults are created on first access (never overwriting existing choices). ' +
      MANDATORY_NOTE +
      ' ' +
      ACCESS_NOTE,
  })
  @ApiResponse({
    status: 200,
    description:
      'data: { userId, transactionalMandatory, mandatoryTypes, channels: { EMAIL, PUSH }, preferences: [{ type, channel, enabled, mandatory }] }.',
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description:
      'Token valid but missing privilege NOTIFICATION.MANAGE_PREFERENCE.',
  })
  async view(@Req() request: AuthenticatedRequest): Promise<PreferencesView> {
    return this.preferences.getPreferences(request.user.id);
  }

  @Put()
  @RequirePrivileges('NOTIFICATION.MANAGE_PREFERENCE')
  @ApiOperation({
    summary: 'Update my notification preferences (partial)',
    description:
      'PARTIAL update: only the submitted (type, channel) combinations change; all others keep their current value. The whole request is atomic — on any rejection nothing is written. Disabling a mandatory (transactional) type is rejected. ' +
      MANDATORY_NOTE +
      ' ' +
      ACCESS_NOTE,
  })
  @ApiBody({
    type: UpdatePreferencesDto,
    examples: {
      disableOptional: {
        summary: 'Disable push for auction activity',
        value: {
          preferences: [
            { type: 'AUCTION_ACTIVITY', channel: 'PUSH', enabled: false },
          ],
        },
      },
      rejectedMandatory: {
        summary: 'Rejected with 400 (ORDER is transactional)',
        value: {
          preferences: [{ type: 'ORDER', channel: 'EMAIL', enabled: false }],
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Updated preference matrix (same shape as GET).',
  })
  @ApiResponse({
    status: 400,
    description:
      'Validation failure, duplicate (type, channel) item (code DUPLICATE_PREFERENCE_ITEM), or attempt to disable a mandatory type (code MANDATORY_PREFERENCE_NOT_DISABLEABLE, details.rejected lists the offending items). Nothing is saved.',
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
      'Not applicable: the resource is the caller’s own preference matrix and is created on demand. Documented per API convention.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: updates are idempotent upserts on a UNIQUE (user_id, type, channel) key. Documented per API convention.',
  })
  async update(
    @Req() request: AuthenticatedRequest,
    @Body() body: UpdatePreferencesDto,
  ): Promise<PreferencesView> {
    return this.preferences.updatePreferences(
      request.user.id,
      body.preferences,
    );
  }
}
