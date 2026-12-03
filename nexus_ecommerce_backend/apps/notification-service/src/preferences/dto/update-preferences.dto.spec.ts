import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { NOTIFICATION_TYPES } from '../preference.constants.js';
import { UpdatePreferencesDto } from './update-preferences.dto.js';

function toDto(body: unknown): UpdatePreferencesDto {
  return plainToInstance(UpdatePreferencesDto, body);
}

describe('UpdatePreferencesDto', () => {
  it('accepts a valid partial update', async () => {
    const dto = toDto({
      preferences: [
        { type: 'AUCTION_ACTIVITY', channel: 'PUSH', enabled: false },
        { type: 'SHIPPING', channel: 'EMAIL', enabled: true },
      ],
    });
    await expect(validate(dto)).resolves.toEqual([]);
    expect(dto.preferences).toHaveLength(2);
  });

  it('rejects an empty preferences array', async () => {
    const errors = await validate(toDto({ preferences: [] }));
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects an unknown notification type key', async () => {
    const errors = await validate(
      toDto({
        preferences: [{ type: 'SYSTEM', channel: 'EMAIL', enabled: true }],
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('preferences');
    const child = Object.values(errors[0].children ?? [])[0];
    expect(child).toBeDefined();
  });

  it('rejects an unsupported channel (SMS is not in the MVP)', async () => {
    const errors = await validate(
      toDto({
        preferences: [{ type: 'ORDER', channel: 'SMS', enabled: true }],
      }),
    );
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects a non-boolean enabled value', async () => {
    const errors = await validate(
      toDto({
        preferences: [{ type: 'ORDER', channel: 'EMAIL', enabled: 'no' }],
      }),
    );
    expect(errors.length).toBeGreaterThan(0);
  });

  it('covers every taxonomy key in the documented enum', () => {
    // Guard against drift between the DTO @IsIn enum and the constants.
    expect([...NOTIFICATION_TYPES]).toEqual([
      'ORDER',
      'PAYMENT',
      'AUCTION_WON',
      'AUCTION_PAYMENT_TIMEOUT',
      'AUCTION_ACTIVITY',
      'SHIPPING',
      'ACCOUNT',
    ]);
  });
});
