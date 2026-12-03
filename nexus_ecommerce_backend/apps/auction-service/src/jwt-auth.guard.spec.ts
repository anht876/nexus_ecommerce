import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  JwtAuthGuard,
  OptionalJwtAuthGuard,
  type AuthenticatedRequest,
  type OptionalAuthenticatedRequest,
} from './jwt-auth.guard.js';

function context(request: AuthenticatedRequest): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rejects a missing or non-string Authorization header', async () => {
    const verifyAsync = vi.fn();
    const guard = new JwtAuthGuard({ verifyAsync } as unknown as JwtService);
    await expect(
      guard.canActivate(context({ headers: {} } as AuthenticatedRequest)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      guard.canActivate(
        context({ headers: { authorization: ['Bearer token'] } } as never),
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects invalid tokens and tokens missing required claims', async () => {
    const verifyAsync = vi
      .fn()
      .mockRejectedValueOnce(new Error('expired'))
      .mockResolvedValueOnce({ sub: '', sid: 'session' });
    const guard = new JwtAuthGuard({ verifyAsync } as unknown as JwtService);
    const request = { headers: { authorization: 'Bearer token' } };
    await expect(guard.canActivate(context(request))).rejects.toMatchObject({
      status: 401,
      response: expect.objectContaining({ code: 'AUTH_TOKEN_INVALID' }),
    });
    await expect(guard.canActivate(context(request))).rejects.toMatchObject({
      status: 401,
      response: expect.objectContaining({ code: 'AUTH_TOKEN_INVALID' }),
    });
  });

  it('maps verified JWT claims to the authenticated request', async () => {
    const verifyAsync = vi.fn().mockResolvedValue({
      sub: 'user-id',
      email: 'buyer@example.test',
      sid: 'session-id',
      roles: ['Buyer'],
      permissions: ['AUCTION.BID'],
    });
    const guard = new JwtAuthGuard({ verifyAsync } as unknown as JwtService);
    const request = {
      headers: { authorization: 'Bearer signed-token' },
    } as AuthenticatedRequest;
    await expect(guard.canActivate(context(request))).resolves.toBe(true);
    expect(request.user).toEqual({
      id: 'user-id',
      email: 'buyer@example.test',
      fullName: '',
      roles: ['Buyer'],
      permissions: ['AUCTION.BID'],
      sessionId: 'session-id',
    });
    expect(verifyAsync).toHaveBeenCalledWith('signed-token', {
      issuer: process.env.JWT_ISSUER || 'nexus-identity-service',
      audience: process.env.JWT_AUDIENCE || 'nexus-client',
      clockTolerance: 5,
    });
  });
});

describe('OptionalJwtAuthGuard', () => {
  it('allows a request without an Authorization header', async () => {
    const verifyAsync = vi.fn();
    const guard = new OptionalJwtAuthGuard({
      verifyAsync,
    } as unknown as JwtService);
    const request = { headers: {} } as OptionalAuthenticatedRequest;

    await expect(guard.canActivate(context(request as never))).resolves.toBe(
      true,
    );
    expect(request.user).toBeUndefined();
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  it('still rejects an invalid supplied token', async () => {
    const guard = new OptionalJwtAuthGuard({
      verifyAsync: vi.fn().mockRejectedValue(new Error('expired')),
    } as unknown as JwtService);
    await expect(
      guard.canActivate(
        context({
          headers: { authorization: 'Bearer invalid' },
        } as AuthenticatedRequest),
      ),
    ).rejects.toMatchObject({ status: 401 });
  });
});
