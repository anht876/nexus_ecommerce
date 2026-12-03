import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { DEVICE_TOKEN_PLATFORMS } from '../device-tokens.service.js';
import { RegisterDeviceTokenDto } from './register-device-token.dto.js';

function toDto(body: unknown): RegisterDeviceTokenDto {
  return plainToInstance(RegisterDeviceTokenDto, body);
}

describe('RegisterDeviceTokenDto', () => {
  it('accepts a valid registration', async () => {
    const dto = toDto({
      token: 'fcm-registration-token-0123456789',
      platform: 'ANDROID',
    });
    await expect(validate(dto)).resolves.toEqual([]);
  });

  it.each([...DEVICE_TOKEN_PLATFORMS])(
    'accepts platform %s',
    async (platform) => {
      const dto = toDto({ token: 'x'.repeat(16), platform });
      await expect(validate(dto)).resolves.toEqual([]);
    },
  );

  it('rejects an unknown platform', async () => {
    const errors = await validate(
      toDto({ token: 'x'.repeat(16), platform: 'SMS' }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('platform');
  });

  it('rejects a token shorter than 16 characters', async () => {
    const errors = await validate(
      toDto({ token: 'too-short', platform: 'IOS' }),
    );
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects an oversized token', async () => {
    const errors = await validate(
      toDto({ token: 'x'.repeat(4097), platform: 'IOS' }),
    );
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects non-string tokens and missing fields', async () => {
    await expect(
      validate(toDto({ token: 123456789012345678, platform: 'WEB' })),
    ).resolves.toHaveLength(1);
    await expect(validate(toDto({ platform: 'WEB' }))).resolves.toHaveLength(1);
    await expect(
      validate(toDto({ token: 'x'.repeat(20) })),
    ).resolves.toHaveLength(1);
  });

  it('covers the documented platform enum', () => {
    expect([...DEVICE_TOKEN_PLATFORMS]).toEqual(['ANDROID', 'IOS', 'WEB']);
  });
});
