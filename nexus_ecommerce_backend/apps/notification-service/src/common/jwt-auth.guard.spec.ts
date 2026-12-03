/**
 * NEX-PLAT-03: JWT Guard Tests
 *
 * These tests verify the stateless JWT verification strategy used by Notification
 * (mirrored from catalog-service) to authenticate requests without direct Identity DB access.
 *
 * Covers:
 * - Valid token → request.user populated, canActivate = true
 * - Missing token → 401 AUTH_TOKEN_REQUIRED
 * - Expired token → 401 AUTH_TOKEN_INVALID
 * - Wrong signature → 401 AUTH_TOKEN_INVALID
 * - Wrong issuer → 401 AUTH_TOKEN_INVALID
 * - Wrong audience → 401 AUTH_TOKEN_INVALID
 * - Missing required claims (sub / sid) → 401 AUTH_TOKEN_INVALID
 *
 * PLAT-03 contract:
 *   - 401 = authentication failure (missing/invalid/expired token)
 *   - 403 = authorization failure (valid token, insufficient privilege)
 *     This is enforced by PrivilegeGuard (tested separately)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException, ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

type MockRequest = {
  headers: Record<string, string | undefined>;
  user?: unknown;
};

function makeContext(req: MockRequest): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

function makeValidPayload() {
  return {
    sub: 'user-123',
    email: 'user@test.com',
    fullName: 'Test User',
    sid: 'session-abc',
    roles: ['SELLER'],
    permissions: ['PRODUCT.CREATE'],
    iss: 'nexus-identity-service',
    aud: 'nexus-client',
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
}

// ─── JwtAuthGuard — PLAT-03 ──────────────────────────────────────────────────

describe('JwtAuthGuard (NEX-PLAT-03)', () => {
  let guard: JwtAuthGuard;
  let jwtService: JwtService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JwtAuthGuard,
        {
          provide: JwtService,
          useValue: { verifyAsync: vi.fn() },
        },
      ],
    }).compile();

    guard = module.get(JwtAuthGuard);
    jwtService = module.get(JwtService);
  });

  // ── Valid token ─────────────────────────────────────────────────────────

  describe('valid token', () => {
    it('returns true and populates request.user', async () => {
      const payload = makeValidPayload();
      vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce(payload);

      const req: MockRequest = {
        headers: { authorization: 'Bearer valid.token.here' },
      };
      const result = await guard.canActivate(makeContext(req));

      expect(result).toBe(true);
      expect((req.user as any).id).toBe('user-123');
      expect((req.user as any).sessionId).toBe('session-abc');
      expect((req.user as any).permissions).toContain('PRODUCT.CREATE');
    });

    it('strips "Bearer " prefix before passing to JwtService', async () => {
      vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce(
        makeValidPayload(),
      );

      const req: MockRequest = {
        headers: { authorization: 'Bearer my.token.string' },
      };
      await guard.canActivate(makeContext(req));

      expect(vi.mocked(jwtService.verifyAsync)).toHaveBeenCalledWith(
        'my.token.string',
        expect.any(Object),
      );
    });

    it('extracts roles and permissions from JWT payload', async () => {
      vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce({
        ...makeValidPayload(),
        roles: ['ADMIN'],
        permissions: ['PRODUCT.ADMIN', 'CATEGORY.CREATE'],
      });

      const req: MockRequest = { headers: { authorization: 'Bearer t' } };
      await guard.canActivate(makeContext(req));

      expect((req.user as any).roles).toEqual(['ADMIN']);
      expect((req.user as any).permissions).toContain('PRODUCT.ADMIN');
    });
  });

  // ── Missing token → 401 ────────────────────────────────────────────────

  describe('missing token', () => {
    it('throws UnauthorizedException when Authorization header is absent', async () => {
      const req: MockRequest = { headers: {} };
      await expect(guard.canActivate(makeContext(req))).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('sets code AUTH_TOKEN_REQUIRED when no token provided', async () => {
      const req: MockRequest = { headers: {} };
      await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
        response: { code: 'AUTH_TOKEN_REQUIRED' },
      });
    });

    it('throws 401 (not 403) — PLAT-03: missing token is authentication failure', async () => {
      const req: MockRequest = { headers: {} };
      try {
        await guard.canActivate(makeContext(req));
        expect.fail('should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(UnauthorizedException);
        expect((err as any).status).toBe(401);
      }
    });
  });

  // ── Wrong signature → 401 ──────────────────────────────────────────────

  describe('wrong signature', () => {
    it('throws UnauthorizedException when JWT signature is invalid', async () => {
      vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
        new Error('invalid signature'),
      );

      const req: MockRequest = {
        headers: { authorization: 'Bearer tampered.token' },
      };
      await expect(guard.canActivate(makeContext(req))).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('sets code AUTH_TOKEN_INVALID for bad signature', async () => {
      vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
        new Error('invalid signature'),
      );

      const req: MockRequest = { headers: { authorization: 'Bearer x' } };
      await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
        response: { code: 'AUTH_TOKEN_INVALID' },
      });
    });
  });

  // ── Expired token → 401 ────────────────────────────────────────────────

  describe('expired token', () => {
    it('throws UnauthorizedException when JWT is expired', async () => {
      vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
        Object.assign(new Error('jwt expired'), { name: 'TokenExpiredError' }),
      );

      const req: MockRequest = {
        headers: { authorization: 'Bearer expired.token' },
      };
      await expect(guard.canActivate(makeContext(req))).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('sets code AUTH_TOKEN_INVALID for expired token', async () => {
      vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
        Object.assign(new Error('jwt expired'), { name: 'TokenExpiredError' }),
      );

      const req: MockRequest = { headers: { authorization: 'Bearer x' } };
      await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
        response: { code: 'AUTH_TOKEN_INVALID' },
      });
    });
  });

  // ── Wrong issuer → 401 ────────────────────────────────────────────────

  describe('wrong issuer', () => {
    it('throws UnauthorizedException when iss claim does not match', async () => {
      vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
        new Error('jwt issuer invalid. expected: nexus-identity-service'),
      );

      const req: MockRequest = {
        headers: { authorization: 'Bearer wrong-issuer.token' },
      };
      await expect(guard.canActivate(makeContext(req))).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  // ── Wrong audience → 401 ─────────────────────────────────────────────

  describe('wrong audience', () => {
    it('throws UnauthorizedException when aud claim does not match', async () => {
      vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
        new Error('jwt audience invalid. expected: nexus-client'),
      );

      const req: MockRequest = {
        headers: { authorization: 'Bearer wrong-aud.token' },
      };
      await expect(guard.canActivate(makeContext(req))).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('sets code AUTH_TOKEN_INVALID for wrong audience', async () => {
      vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
        new Error('jwt audience invalid'),
      );

      const req: MockRequest = { headers: { authorization: 'Bearer x' } };
      await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
        response: { code: 'AUTH_TOKEN_INVALID' },
      });
    });
  });

  // ── Missing required claims → 401 ────────────────────────────────────

  describe('missing required claims', () => {
    it('throws UnauthorizedException when sub claim is missing', async () => {
      vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce({
        // no sub
        sid: 'session-x',
        email: 'x@x.com',
      });

      const req: MockRequest = { headers: { authorization: 'Bearer t' } };
      await expect(guard.canActivate(makeContext(req))).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('throws UnauthorizedException when sid claim is missing', async () => {
      vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce({
        sub: 'user-1',
        // no sid
        email: 'x@x.com',
      });

      const req: MockRequest = { headers: { authorization: 'Bearer t' } };
      await expect(guard.canActivate(makeContext(req))).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('sets code AUTH_TOKEN_INVALID for missing required claims', async () => {
      vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce({ sub: 'x' }); // missing sid

      const req: MockRequest = { headers: { authorization: 'Bearer t' } };
      await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
        response: { code: 'AUTH_TOKEN_INVALID' },
      });
    });
  });

  // ── PLAT-03: 401 vs 403 separation ──────────────────────────────────────

  describe('PLAT-03: 401 authentication vs 403 authorization', () => {
    it('returns 401 for authentication failures (not 403)', async () => {
      vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
        new Error('any verification error'),
      );

      const req: MockRequest = { headers: { authorization: 'Bearer t' } };
      try {
        await guard.canActivate(makeContext(req));
      } catch (err) {
        expect((err as any).status).toBe(401);
        expect((err as any).status).not.toBe(403);
      }
    });

    it('does not expose internal error details in the 401 response', async () => {
      vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
        new Error('SECRET_KEY=abc123 internal message'),
      );

      const req: MockRequest = { headers: { authorization: 'Bearer t' } };
      try {
        await guard.canActivate(makeContext(req));
      } catch (err) {
        // The response message should not contain internal details
        const response = (err as any).response as Record<string, unknown>;
        expect(JSON.stringify(response)).not.toContain('SECRET_KEY');
      }
    });
  });
});
