import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  ValidateNested,
} from 'class-validator';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
  type NotificationChannel,
  type NotificationType,
} from '../preference.constants.js';

/**
 * One (type, channel) switch of PUT /notification-preferences (NEB-74).
 * SYSTEM-domain alerts are operational and intentionally absent from
 * NOTIFICATION_TYPES: they are not user-toggleable.
 */
export class PreferenceItemDto {
  @ApiProperty({
    enum: NOTIFICATION_TYPES,
    example: 'AUCTION_ACTIVITY',
    description:
      'Stable notification type key (contract with NEB-73). ORDER and PAYMENT are transactional: while TRANSACTIONAL_NOTIFICATION_MANDATORY is on, disabling them is rejected with 400.',
  })
  @IsIn(NOTIFICATION_TYPES)
  type!: NotificationType;

  @ApiProperty({
    enum: NOTIFICATION_CHANNELS,
    example: 'EMAIL',
    description: 'Delivery channel (MVP: EMAIL and PUSH; SMS is disabled).',
  })
  @IsIn(NOTIFICATION_CHANNELS)
  channel!: NotificationChannel;

  @ApiProperty({
    example: false,
    description:
      'Desired state. false on a mandatory type rejects the WHOLE request with 400 MANDATORY_PREFERENCE_NOT_DISABLEABLE and saves nothing.',
  })
  @IsBoolean()
  enabled!: boolean;
}

/**
 * Body of PUT /notification-preferences: a PARTIAL update. Only the listed
 * (type, channel) combinations change; everything else keeps its current
 * value. The user id always comes from the JWT, never from the body. The
 * update is atomic: it either fully applies or writes nothing.
 */
export class UpdatePreferencesDto {
  @ApiProperty({
    type: [PreferenceItemDto],
    description:
      'Preference items to change. At least one item; duplicates of the same (type, channel) are rejected with 400 DUPLICATE_PREFERENCE_ITEM.',
    example: [
      { type: 'AUCTION_ACTIVITY', channel: 'PUSH', enabled: false },
      { type: 'SHIPPING', channel: 'EMAIL', enabled: true },
    ],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PreferenceItemDto)
  preferences!: PreferenceItemDto[];
}
