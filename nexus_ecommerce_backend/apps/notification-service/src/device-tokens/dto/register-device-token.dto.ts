import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import {
  DEVICE_TOKEN_PLATFORMS,
  type DeviceTokenPlatform,
} from '../device-tokens.service.js';

/**
 * Body of POST /device-tokens (NEB-76). The user id is NEVER part of the
 * body: it comes from the verified JWT only. The raw token is accepted once,
 * stored encrypted (AES-256-GCM) and never echoed back by any endpoint.
 */
export class RegisterDeviceTokenDto {
  @ApiProperty({
    description:
      'Raw FCM registration token of the device/app instance. Stored encrypted; the API only ever returns its id and metadata. Registering a token that already exists transfers the device to the caller (one device belongs to one user).',
    example: 'fcm_registration_token_example_0123456789abcdef',
    minLength: 16,
    maxLength: 4096,
  })
  @IsString()
  @MinLength(16)
  @MaxLength(4096)
  token!: string;

  @ApiProperty({
    enum: DEVICE_TOKEN_PLATFORMS,
    example: 'ANDROID',
    description: 'Device platform reported by the client app.',
  })
  @IsIn(DEVICE_TOKEN_PLATFORMS)
  platform!: DeviceTokenPlatform;
}
