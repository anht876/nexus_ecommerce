/**
 * Identity Service — JWT auth guard tests (NEX-PLAT-03 dependency)
 *
 * Guard behaviour (updated for main branch version):
 * - JWT verify failure (bad sig / expired / wrong iss / wrong aud) → 401 AUTH_TOKEN_INVALID
 * - Missing Authorization header → 401 AUTH_TOKEN_REQUIRED
 * - Missing sub/sid claims → 401 AUTH_TOKEN_INVALID
 * - Session revoked / no DB row → 401 AUTH_TOKEN_INVALID
 * - DB outage while checking session → 503 IDENTITY_AUTHORIZATION_UNAVAILABLE
 * - Valid token + valid session → 200, request.user populated
 *
 * PLAT-03: 401 for authentication failures, 403 for privilege failures (PrivilegeGuard).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  UnauthorizedException,
  ServiceUnavailableException,
  ExecutionContext,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource, Repository, SelectQueryBuilder } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { JwtAuthGuard } from './jwt-auth.guard.js';

// Generated once per test module; fixtures never depend on hand-written UUIDs.
const TEST_USER_ID = randomUUID();
const TEST_USER_WITHOUT_SESSION_ID = randomUUID();
const TEST_SESSION_ID_1 = randomUUID();
const TEST_SESSION_ID_2 = randomUUID();
const TEST_SESSION_ID_3 = randomUUID();

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeContext(headers: Record<string, string | undefined>) {
  const req: Record<string, unknown> = { headers };
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

/** Minimal DataSource mock: getRepository returns an object with chainable query builder */
function makeDb(sessionRow: Record<string, unknown> | null = null) {
  const qb = {
    innerJoin: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    distinct: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    createQueryBuilder: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    execute: vi.fn().mockResolvedValue({}),
    getRawOne: vi.fn().mockResolvedValue(sessionRow),
    getRawMany: vi.fn().mockResolvedValue([{ code: 'BUYER' }]),
  };

  const repo = {
    findOne: vi.fn().mockResolvedValue({ configValue: '30' }),
    createQueryBuilder: vi.fn().mockReturnValue(qb),
  };

  return {
    getRepository: vi.fn().mockReturnValue(repo),
    query: vi.fn().mockResolvedValue([]),
    _qb: qb,
    _repo: repo,
  } as unknown as DataSource;
}

function makeValidSessionRow() {
  return {
    id: TEST_USER_ID,
    email: 'seller@test.com',
    full_name: 'Test Seller',
    active_mode: 'SELLER',
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('JwtAuthGuard (Identity, NEX-PLAT-03)', () => {
  let guard: JwtAuthGuard;
  let jwtService: JwtService;
  let db: ReturnType<typeof makeDb>;

  beforeEach(async () => {
    db = makeDb(makeValidSessionRow());
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JwtAuthGuard,
        { provide: JwtService, useValue: { verifyAsync: vi.fn() } },
        { provide: DataSource, useValue: db },
      ],
    }).compile();
    guard = module.get(JwtAuthGuard);
    jwtService = module.get(JwtService);
  });

  // ── Missing token ─────────────────────────────────────────────────────────

  it('throws 401 AUTH_TOKEN_REQUIRED when Authorization header is absent', async () => {
    await expect(guard.canActivate(makeContext({}))).rejects.toMatchObject({
      response: { code: 'AUTH_TOKEN_REQUIRED' },
    });
  });

  it('throws UnauthorizedException (401) for missing token — not 403', async () => {
    try {
      await guard.canActivate(makeContext({}));
    } catch (err) {
      expect(err).toBeInstanceOf(UnauthorizedException);
      expect((err as any).status).toBe(401);
    }
  });

  // ── Wrong signature → 401 ─────────────────────────────────────────────────

  it('throws 401 AUTH_TOKEN_INVALID when JWT signature is invalid', async () => {
    vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
      new Error('invalid signature'),
    );
    await expect(
      guard.canActivate(
        makeContext({ authorization: 'Bearer tampered.token' }),
      ),
    ).rejects.toMatchObject({ response: { code: 'AUTH_TOKEN_INVALID' } });
  });

  it('throws UnauthorizedException (not ServiceUnavailableException) for bad signature', async () => {
    vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
      new Error('invalid signature'),
    );
    await expect(
      guard.canActivate(makeContext({ authorization: 'Bearer x' })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  // ── Expired token → 401 ───────────────────────────────────────────────────

  it('throws 401 AUTH_TOKEN_INVALID when JWT is expired', async () => {
    vi.mocked(jwtService.verifyAsync).mockRejectedValueOnce(
      Object.assign(new Error('jwt expired'), { name: 'TokenExpiredError' }),
    );
    await expect(
      guard.canActivate(makeContext({ authorization: 'Bearer expired.token' })),
    ).rejects.toMatchObject({ response: { code: 'AUTH_TOKEN_INVALID' } });
  });

  // ── Missing required claims → 401 ────────────────────────────────────────

  it('throws 401 AUTH_TOKEN_INVALID when sub claim is missing', async () => {
    vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce({
      sid: TEST_SESSION_ID_1,
    }); // no sub
    await expect(
      guard.canActivate(makeContext({ authorization: 'Bearer t' })),
    ).rejects.toMatchObject({ response: { code: 'AUTH_TOKEN_INVALID' } });
  });

  it('throws 401 AUTH_TOKEN_INVALID when sid claim is missing', async () => {
    vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce({
      sub: TEST_USER_WITHOUT_SESSION_ID,
    }); // no sid
    await expect(
      guard.canActivate(makeContext({ authorization: 'Bearer t' })),
    ).rejects.toMatchObject({ response: { code: 'AUTH_TOKEN_INVALID' } });
  });

  // ── Revoked / expired session → 401 ──────────────────────────────────────

  it('throws 401 AUTH_TOKEN_INVALID when session is revoked (no row returned)', async () => {
    // Override the mock DB to return null for getRawOne (session not found)
    const dbNoSession = makeDb(null);
    const module2: TestingModule = await Test.createTestingModule({
      providers: [
        JwtAuthGuard,
        {
          provide: JwtService,
          useValue: {
            verifyAsync: vi.fn().mockResolvedValue({
              sub: TEST_USER_ID,
              sid: TEST_SESSION_ID_2,
            }),
          },
        },
        { provide: DataSource, useValue: dbNoSession },
      ],
    }).compile();
    const guardWithNoSession = module2.get(JwtAuthGuard);

    await expect(
      guardWithNoSession.canActivate(
        makeContext({ authorization: 'Bearer valid.but.revoked' }),
      ),
    ).rejects.toMatchObject({ response: { code: 'AUTH_TOKEN_INVALID' } });
  });

  // ── DB outage → 503 ───────────────────────────────────────────────────────

  it('throws 503 IDENTITY_AUTHORIZATION_UNAVAILABLE when DB query fails', async () => {
    vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce({
      sub: TEST_USER_ID,
      sid: TEST_SESSION_ID_1,
    });
    (db as any).getRepository = vi.fn().mockReturnValue({
      findOne: vi.fn().mockRejectedValue(new Error('Connection refused')),
      createQueryBuilder: vi.fn(),
    });

    await expect(
      guard.canActivate(makeContext({ authorization: 'Bearer valid.token' })),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  // ── Valid token + session ──────────────────────────────────────────────────

  it('returns true and populates request.user when token and session are valid', async () => {
    vi.mocked(jwtService.verifyAsync).mockResolvedValueOnce({
      sub: TEST_USER_ID,
      sid: TEST_SESSION_ID_3,
      email: 'seller@test.com',
    });

    const req: Record<string, unknown> = {
      headers: { authorization: 'Bearer valid.jwt.token' },
    };
    const ctx = {
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;

    const result = await guard.canActivate(ctx);

    expect(result).toBe(true);
    expect((req['user'] as any).id).toBe(TEST_USER_ID);
    expect((req['user'] as any).sessionId).toBe(TEST_SESSION_ID_3);
  });
});
