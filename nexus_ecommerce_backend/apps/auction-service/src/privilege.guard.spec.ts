import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OptionalPrivilegeGuard, PrivilegeGuard } from './privilege.guard.js';

function context(request: {
  user?: { permissions?: string[] };
}): ExecutionContext {
  return {
    getHandler: () => 'handler',
    getClass: () => 'controller',
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('PrivilegeGuard', () => {
  afterEach(() => vi.restoreAllMocks());

  it('allows a route without a declared privilege', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(undefined),
    };
    const guard = new PrivilegeGuard(reflector as unknown as Reflector);
    expect(guard.canActivate(context({}))).toBe(true);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
      expect.any(String),
      ['handler', 'controller'],
    );
  });

  it('returns 401 if a required-privilege route has no authenticated user', () => {
    const guard = new PrivilegeGuard({
      getAllAndOverride: vi.fn().mockReturnValue(['AUCTION.BID']),
    } as unknown as Reflector);
    expect(() => guard.canActivate(context({}))).toThrow(UnauthorizedException);
  });

  it('returns 403 for missing privileges and allows a matching permission', () => {
    const guard = new PrivilegeGuard({
      getAllAndOverride: vi.fn().mockReturnValue(['AUCTION.BID']),
    } as unknown as Reflector);
    expect(() =>
      guard.canActivate(context({ user: { permissions: ['AUCTION.VIEW'] } })),
    ).toThrow(ForbiddenException);
    expect(
      guard.canActivate(
        context({ user: { permissions: ['AUCTION.BID', 'AUCTION.VIEW'] } }),
      ),
    ).toBe(true);
  });

  it('allows anonymous reads and still checks privileges for authenticated callers', () => {
    const guard = new OptionalPrivilegeGuard({
      getAllAndOverride: vi.fn().mockReturnValue(['AUCTION.VIEW']),
    } as unknown as Reflector);
    expect(guard.canActivate(context({}))).toBe(true);
    expect(() =>
      guard.canActivate(context({ user: { permissions: ['AUCTION.BID'] } })),
    ).toThrow(ForbiddenException);
    expect(
      guard.canActivate(context({ user: { permissions: ['AUCTION.VIEW'] } })),
    ).toBe(true);
  });
});
