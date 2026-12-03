import { NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { REQUIRED_PRIVILEGES } from '../common/require-privilege.decorator.js';
import { DeviceTokensController } from './device-tokens.controller.js';
import type { DeviceTokensService } from './device-tokens.service.js';

const USER_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const DEVICE_ID = 'dddddddd-4444-4444-8444-444444444444';

function request(id = USER_ID): AuthenticatedRequest {
  return {
    user: {
      id,
      email: 'buyer@example.com',
      fullName: 'Buyer',
      roles: ['BUYER'],
      permissions: ['NOTIFICATION.MANAGE_PREFERENCE'],
      sessionId: 'sid-1',
    },
  } as AuthenticatedRequest;
}

const REGISTERED = {
  id: DEVICE_ID,
  platform: 'ANDROID' as const,
  createdAt: new Date('2026-11-05T00:00:00Z'),
  inserted: true,
  ownershipTransferred: false,
};

describe('DeviceTokensController', () => {
  function build(unregisterResult = true) {
    const register = vi.fn(async () => REGISTERED);
    const unregister = vi.fn(async () => unregisterResult);
    const deviceTokens = {
      register,
      unregister,
    } as unknown as DeviceTokensService;
    return {
      controller: new DeviceTokensController(deviceTokens),
      register,
      unregister,
    };
  }

  it('guards both routes with JWT auth + privilege checks', () => {
    const guards = Reflect.getMetadata(
      '__guards__',
      DeviceTokensController,
    ) as unknown[];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(PrivilegeGuard);
  });

  it('requires NOTIFICATION.MANAGE_PREFERENCE on register and unregister', () => {
    const reflector = new Reflector();
    for (const method of ['register', 'unregister'] as const) {
      expect(
        reflector.get<string[]>(
          REQUIRED_PRIVILEGES,
          DeviceTokensController.prototype[method],
        ),
      ).toEqual(['NOTIFICATION.MANAGE_PREFERENCE']);
    }
  });

  it('register passes the JWT user id and the DTO fields only', async () => {
    const { controller, register } = build();

    const result = await controller.register(request(), {
      token: 'raw-fcm-token-value',
      platform: 'ANDROID',
    });

    expect(result).toBe(REGISTERED);
    expect(register).toHaveBeenCalledWith(USER_ID, {
      token: 'raw-fcm-token-value',
      platform: 'ANDROID',
    });
  });

  it('register never forwards a body-supplied userId (JWT only)', async () => {
    const { controller, register } = build();

    await controller.register(request(), {
      // A smuggled userId is not part of the DTO and must never be read.
      token: 'raw-fcm-token-value',
      platform: 'WEB',
      userId: 'attacker',
    } as never);

    expect(register).toHaveBeenCalledWith(USER_ID, {
      token: 'raw-fcm-token-value',
      platform: 'WEB',
    });
  });

  it('unregister scopes the delete to the caller and reports success', async () => {
    const { controller, unregister } = build(true);

    await expect(controller.unregister(request(), DEVICE_ID)).resolves.toEqual({
      deleted: true,
      id: DEVICE_ID,
    });
    expect(unregister).toHaveBeenCalledWith(USER_ID, DEVICE_ID);
  });

  it('unregister maps a foreign or unknown device to 404', async () => {
    const { controller } = build(false);

    const error = await controller
      .unregister(request(), DEVICE_ID)
      .then(() => null)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as NotFoundException).getStatus()).toBe(404);
    expect((error as NotFoundException).getResponse()).toMatchObject({
      code: 'DEVICE_TOKEN_NOT_FOUND',
    });
  });
});
