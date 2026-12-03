import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedRequest } from './jwt-auth.guard.js';
import { PrivilegeGuard } from './privilege.guard.js';

function makeContext(request: Partial<AuthenticatedRequest>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function makeGuard(required: string[] | undefined) {
  const reflector = {
    getAllAndOverride: vi.fn(() => required),
  } as unknown as Reflector;
  return new PrivilegeGuard(reflector);
}

const adminRequest: Partial<AuthenticatedRequest> = {
  user: {
    id: 'admin-1',
    email: 'admin@nexus.local',
    fullName: 'Admin',
    roles: ['ADMIN'],
    permissions: ['EVENT_LOG.VIEW', 'EVENT_LOG.VIEW_DETAIL'],
    sessionId: 'session-1',
  },
};

describe('PrivilegeGuard', () => {
  it('allows routes without required privileges', () => {
    const guard = makeGuard(undefined);
    expect(guard.canActivate(makeContext({}))).toBe(true);
  });

  it('throws 401 when JwtAuthGuard did not populate request.user', () => {
    const guard = makeGuard(['EVENT_LOG.VIEW']);
    expect(() => guard.canActivate(makeContext({}))).toThrow(
      UnauthorizedException,
    );
  });

  it('allows a Support Staff token carrying EVENT_LOG.VIEW', () => {
    const guard = makeGuard(['EVENT_LOG.VIEW']);
    expect(guard.canActivate(makeContext(adminRequest))).toBe(true);
  });

  it('throws 403 with the missing privileges when the token lacks them', () => {
    const guard = makeGuard(['EVENT_LOG.VIEW', 'EVENT_LOG.VIEW_DETAIL']);
    const buyer = {
      user: {
        ...adminRequest.user!,
        roles: ['BUYER'],
        permissions: ['NOTIFICATION.VIEW'],
      },
    };
    try {
      guard.canActivate(makeContext(buyer));
      expect.fail('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      const response = (error as ForbiddenException).getResponse() as {
        code: string;
        details: { required: string[] };
      };
      expect(response.code).toBe('INSUFFICIENT_PRIVILEGES');
      expect(response.details.required).toEqual([
        'EVENT_LOG.VIEW',
        'EVENT_LOG.VIEW_DETAIL',
      ]);
    }
  });
});
