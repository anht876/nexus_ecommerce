import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { REQUIRED_PRIVILEGES } from '../common/require-privilege.decorator.js';
import { NotificationHistoryController } from './notification-history.controller.js';
import type { NotificationHistoryService } from './notification-history.service.js';

const USER_ID = '4b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21';

function request(userId = USER_ID): AuthenticatedRequest {
  return {
    user: {
      id: userId,
      email: 'user@example.com',
      fullName: 'User',
      roles: ['BUYER'],
      permissions: ['NOTIFICATION.VIEW'],
      sessionId: 'session-1',
    },
  } as AuthenticatedRequest;
}

describe('NotificationHistoryController', () => {
  function build() {
    const list = vi.fn(async () => ({
      items: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
      empty: true,
      message: 'No Data' as const,
    }));
    const unreadCount = vi.fn(async () => ({ unreadCount: 2 }));
    const markRead = vi.fn(async () => ({ id: 'n-1' }));
    const markAllRead = vi.fn(async () => ({ updated: 2 }));
    const history = {
      list,
      unreadCount,
      markRead,
      markAllRead,
    } as unknown as NotificationHistoryService;
    return {
      controller: new NotificationHistoryController(history),
      list,
      unreadCount,
      markRead,
      markAllRead,
    };
  }

  it('guards every route with JWT auth + privilege checks', () => {
    const guards = Reflect.getMetadata(
      '__guards__',
      NotificationHistoryController,
    ) as unknown[];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(PrivilegeGuard);
  });

  it.each(['list', 'unreadCount', 'markRead', 'markAllRead'])(
    'requires NOTIFICATION.VIEW on %s',
    (method) => {
      const reflector = new Reflector();
      const required = reflector.get<string[]>(
        REQUIRED_PRIVILEGES,
        NotificationHistoryController.prototype[
          method as keyof NotificationHistoryController
        ] as never,
      );
      expect(required).toEqual(['NOTIFICATION.VIEW']);
    },
  );

  it('scopes every call to the token user id (never to a request parameter)', async () => {
    const { controller, list, unreadCount, markRead, markAllRead } = build();

    await controller.list(request(), { page: 2 });
    expect(list).toHaveBeenCalledWith(USER_ID, { page: 2 });

    await controller.unreadCount(request());
    expect(unreadCount).toHaveBeenCalledWith(USER_ID);

    await controller.markRead(request(), 'n-1');
    expect(markRead).toHaveBeenCalledWith(USER_ID, 'n-1');

    await controller.markAllRead(request());
    expect(markAllRead).toHaveBeenCalledWith(USER_ID);
  });

  it('exposes exactly the four history operations (view and mark only)', () => {
    const publicMethods = Object.getOwnPropertyNames(
      NotificationHistoryController.prototype,
    ).filter((name) => name !== 'constructor');
    expect(publicMethods.sort()).toEqual([
      'list',
      'markAllRead',
      'markRead',
      'unreadCount',
    ]);
  });
});
