import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { REQUIRED_PRIVILEGES } from '../common/require-privilege.decorator.js';
import { PreferencesController } from './preferences.controller.js';
import type {
  PreferencesService,
  PreferencesView,
} from './preferences.service.js';

const USER_ID = '2f1c1f0e-6f1b-4b1e-8b3e-0c0b6a5f4e3d';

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

const VIEW: PreferencesView = {
  userId: USER_ID,
  transactionalMandatory: true,
  mandatoryTypes: ['ORDER', 'PAYMENT'],
  channels: { EMAIL: true, PUSH: true },
  preferences: [],
};

describe('PreferencesController', () => {
  function build() {
    const getPreferences = vi.fn(async () => VIEW);
    const updatePreferences = vi.fn(async () => VIEW);
    const preferences = {
      getPreferences,
      updatePreferences,
    } as unknown as PreferencesService;
    return {
      controller: new PreferencesController(preferences),
      getPreferences,
      updatePreferences,
    };
  }

  it('guards both routes with JWT auth + privilege checks', () => {
    const guards = Reflect.getMetadata(
      '__guards__',
      PreferencesController,
    ) as unknown[];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(PrivilegeGuard);
  });

  it('requires NOTIFICATION.MANAGE_PREFERENCE on view and update', () => {
    const reflector = new Reflector();
    for (const method of ['view', 'update'] as const) {
      expect(
        reflector.get<string[]>(
          REQUIRED_PRIVILEGES,
          PreferencesController.prototype[method],
        ),
      ).toEqual(['NOTIFICATION.MANAGE_PREFERENCE']);
    }
  });

  it('view passes the JWT user id to the service', async () => {
    const { controller, getPreferences } = build();
    await expect(controller.view(request())).resolves.toBe(VIEW);
    expect(getPreferences).toHaveBeenCalledWith(USER_ID);
  });

  it('update passes the JWT user id and the submitted items only', async () => {
    const { controller, updatePreferences } = build();
    const body = {
      preferences: [
        {
          type: 'AUCTION_ACTIVITY' as const,
          channel: 'PUSH' as const,
          enabled: false,
        },
      ],
    };
    await expect(controller.update(request(), body)).resolves.toBe(VIEW);
    expect(updatePreferences).toHaveBeenCalledWith(USER_ID, body.preferences);
  });

  it('never trusts a user id from anywhere but the token', async () => {
    const { controller, updatePreferences } = build();
    // A caller-supplied userId in the request object is ignored.
    const spoofed = {
      ...request(),
      body: { userId: 'attacker' },
    } as unknown as AuthenticatedRequest;
    await controller.update(spoofed, { preferences: [] });
    expect(updatePreferences).toHaveBeenCalledWith(USER_ID, []);
  });
});
