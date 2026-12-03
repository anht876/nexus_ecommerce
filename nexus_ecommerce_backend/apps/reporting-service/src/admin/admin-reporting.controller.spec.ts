import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { PrivilegeGuard } from '../auth/privilege.guard.js';
import { AdminReportingController } from './admin-reporting.controller.js';
import { AdminReportingService } from './admin-reporting.service.js';

describe('AdminReportingController & Access Control (401 / 403 Tests)', () => {
  let controller: AdminReportingController;
  let service: AdminReportingService;
  let jwtService: JwtService;
  let configService: ConfigService;
  let authGuard: JwtAuthGuard;
  let privilegeGuard: PrivilegeGuard;
  let reflector: Reflector;

  beforeEach(() => {
    service = {
      getOverviewReport: vi.fn(async () => ({ overview: true })),
      getDailyReport: vi.fn(async () => ({ daily: true })),
      getEventsAuditLog: vi.fn(async () => ({ events: true })),
    } as unknown as AdminReportingService;

    controller = new AdminReportingController(service);

    jwtService = {
      verifyAsync: vi.fn(async (token: string) => {
        if (token === 'valid-admin-token') {
          return {
            sub: 'usr-admin-1',
            roles: ['ADMIN'],
            permissions: ['REPORT.VIEW'],
          };
        }
        if (token === 'valid-report-viewer-token') {
          return {
            sub: 'usr-analyst-1',
            roles: ['BUYER'],
            permissions: ['REPORT.VIEW'],
          };
        }
        if (token === 'valid-unprivileged-token') {
          return {
            sub: 'usr-buyer-1',
            roles: ['BUYER'],
            permissions: ['PROFILE.VIEW'],
          };
        }
        throw new Error('Invalid or expired token');
      }),
    } as unknown as JwtService;

    configService = {
      get: vi.fn(() => 'test-secret'),
    } as unknown as ConfigService;

    authGuard = new JwtAuthGuard(jwtService, configService);

    reflector = {
      getAllAndOverride: vi.fn(() => ['REPORT.VIEW']),
    } as unknown as Reflector;

    privilegeGuard = new PrivilegeGuard(reflector);
  });

  function createMockContext(
    authHeader?: string,
    user?: any,
  ): ExecutionContext {
    const request: any = {
      headers: {
        authorization: authHeader,
      },
      user,
    };

    return {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({}),
      }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;
  }

  describe('Authentication (401 Unauthorized)', () => {
    it('throws 401 when Authorization header is missing', async () => {
      const context = createMockContext(undefined);
      await expect(authGuard.canActivate(context)).rejects.toThrow(
        UnauthorizedException,
      );
      try {
        await authGuard.canActivate(context);
      } catch (err: any) {
        expect(err.response.code).toBe('AUTH_TOKEN_REQUIRED');
      }
    });

    it('throws 401 when Authorization scheme is not Bearer', async () => {
      const context = createMockContext('Basic dXNlcjpwYXNz');
      await expect(authGuard.canActivate(context)).rejects.toThrow(
        UnauthorizedException,
      );
      try {
        await authGuard.canActivate(context);
      } catch (err: any) {
        expect(err.response.code).toBe('AUTH_TOKEN_INVALID');
      }
    });

    it('throws 401 when Bearer token is invalid or expired', async () => {
      const context = createMockContext('Bearer invalid-expired-token');
      await expect(authGuard.canActivate(context)).rejects.toThrow(
        UnauthorizedException,
      );
      try {
        await authGuard.canActivate(context);
      } catch (err: any) {
        expect(err.response.code).toBe('AUTH_TOKEN_INVALID');
      }
    });

    it('authenticates successfully when Bearer token is valid', async () => {
      const context = createMockContext('Bearer valid-admin-token');
      const allowed = await authGuard.canActivate(context);
      expect(allowed).toBe(true);
      const req = context.switchToHttp().getRequest();
      expect(req.user).toBeDefined();
      expect(req.user.id).toBe('usr-admin-1');
      expect(req.user.permissions).toContain('REPORT.VIEW');
    });
  });

  describe('Authorization & Privilege Enforcement (403 Forbidden)', () => {
    it('throws 403 Forbidden when authenticated user lacks REPORT.VIEW privilege', () => {
      const context = createMockContext('Bearer valid-unprivileged-token', {
        id: 'usr-buyer-1',
        roles: ['BUYER'],
        permissions: ['PROFILE.VIEW'], // Missing REPORT.VIEW
      });

      expect(() => privilegeGuard.canActivate(context)).toThrow(
        ForbiddenException,
      );
      try {
        privilegeGuard.canActivate(context);
      } catch (err: any) {
        expect(err.response.code).toBe('INSUFFICIENT_PRIVILEGES');
        expect(err.response.details.required).toContain('REPORT.VIEW');
      }
    });

    it('allows access when user has REPORT.VIEW privilege', () => {
      const context = createMockContext('Bearer valid-report-viewer-token', {
        id: 'usr-analyst-1',
        roles: ['BUYER'],
        permissions: ['REPORT.VIEW'],
      });

      const allowed = privilegeGuard.canActivate(context);
      expect(allowed).toBe(true);
    });

    it('allows access when user has ADMIN role even if permissions list is empty', () => {
      const context = createMockContext('Bearer valid-admin-token', {
        id: 'usr-admin-1',
        roles: ['ADMIN'],
        permissions: [],
      });

      const allowed = privilegeGuard.canActivate(context);
      expect(allowed).toBe(true);
    });
  });

  describe('Controller Endpoint Delegations', () => {
    it('delegates getOverview to AdminReportingService', async () => {
      const query = { dimensionType: 'OVERALL' };
      const res = await controller.getOverview(query);
      expect(service.getOverviewReport).toHaveBeenCalledWith(query);
      expect(res).toEqual({ overview: true });
    });

    it('delegates getDaily to AdminReportingService', async () => {
      const query = { page: 1, limit: 10 };
      const res = await controller.getDaily(query);
      expect(service.getDailyReport).toHaveBeenCalledWith(query);
      expect(res).toEqual({ daily: true });
    });

    it('delegates getEvents to AdminReportingService', async () => {
      const query = { page: 1, limit: 20 };
      const res = await controller.getEvents(query);
      expect(service.getEventsAuditLog).toHaveBeenCalledWith(query);
      expect(res).toEqual({ events: true });
    });
  });
});
