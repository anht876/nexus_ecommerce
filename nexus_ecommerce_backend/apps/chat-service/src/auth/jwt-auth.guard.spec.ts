import { describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard.js';

const validClaims = {
  sub: 'c1909d6f-5167-48a9-883c-cf5db312cabc',
  sid: '8fbe1713-7aa5-4998-90dd-94e84b5b31cd',
  email: 'buyer@example.test',
  roles: ['BUYER'],
  permissions: ['PROFILE.VIEW'],
};

function harness(authorization?: unknown, claims: unknown = validClaims) {
  const request: { headers: Record<string, unknown>; user?: unknown } = {
    headers: authorization === undefined ? {} : { authorization },
  };
  const verifyAsync = vi.fn().mockResolvedValue(claims);
  const guard = new JwtAuthGuard({ verifyAsync } as unknown as JwtService);
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { request, verifyAsync, guard, context };
}

describe('Chat JWT ingress contract', () => {
  it.each([
    undefined,
    '',
    'token-only',
    'Basic abc',
    'Bearer',
    'Bearer ',
    'Bearer abc def',
    ['Bearer abc'],
  ])(
    'rejects malformed Authorization header %s before JWT verification',
    async (header) => {
      const h = harness(header);
      await expect(h.guard.canActivate(h.context)).rejects.toMatchObject({
        response: { code: 'AUTH_TOKEN_REQUIRED' },
      });
      expect(h.verifyAsync).not.toHaveBeenCalled();
    },
  );

  it('accepts Bearer header case-insensitively, verifies issuer/audience and populates user', async () => {
    const h = harness('bEaReR good.jwt.token');
    await expect(h.guard.canActivate(h.context)).resolves.toBe(true);
    expect(h.verifyAsync).toHaveBeenCalledWith(
      'good.jwt.token',
      expect.objectContaining({
        issuer: 'nexus-identity-service',
        audience: 'nexus-client',
      }),
    );
    expect(h.request.user).toMatchObject({
      id: validClaims.sub,
      sessionId: validClaims.sid,
      roles: ['BUYER'],
      permissions: ['PROFILE.VIEW'],
    });
  });

  it.each([
    { sub: '', sid: validClaims.sid, roles: ['BUYER'] },
    { sub: validClaims.sub, roles: ['BUYER'] },
    { sub: validClaims.sub, sid: validClaims.sid, roles: 'BUYER' },
    { sub: validClaims.sub, sid: validClaims.sid, roles: ['BUYER', 123] },
    { sub: validClaims.sub, sid: '', roles: ['BUYER'] },
    { sub: validClaims.sub, sid: validClaims.sid, roles: [] },
    { sub: validClaims.sub, sid: validClaims.sid, roles: ['ADMIN'] },
  ])('rejects invalid identity claims', async (claims) => {
    const h = harness('Bearer abc', claims);
    await expect(h.guard.canActivate(h.context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('does not trust non-string permission claims', async () => {
    const h = harness('Bearer abc', {
      ...validClaims,
      permissions: ['PROFILE.VIEW', 10, null],
    });
    await h.guard.canActivate(h.context);
    expect((h.request.user as { permissions: string[] }).permissions).toEqual([
      'PROFILE.VIEW',
    ]);
  });

  it('returns 401 when signature verification fails', async () => {
    const h = harness('Bearer abc');
    h.verifyAsync.mockRejectedValueOnce(new Error('invalid signature'));
    await expect(h.guard.canActivate(h.context)).rejects.toMatchObject({
      response: { code: 'AUTH_TOKEN_INVALID' },
    });
    expect(h.request.user).toBeUndefined();
  });
});
