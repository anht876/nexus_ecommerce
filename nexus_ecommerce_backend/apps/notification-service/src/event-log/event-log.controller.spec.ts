import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { REQUIRED_PRIVILEGES } from '../common/require-privilege.decorator.js';
import { EventLogController } from './event-log.controller.js';
import type { EventLogService } from './event-log.service.js';

describe('EventLogController', () => {
  function build() {
    const list = vi.fn(async () => ({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
      empty: true,
      message: 'No Data' as const,
    }));
    const detail = vi.fn(async () => ({ id: 'log-1' }));
    const eventLogs = { list, detail } as unknown as EventLogService;
    return { controller: new EventLogController(eventLogs), list, detail };
  }

  it('guards both routes with JWT auth + privilege checks', () => {
    // @UseGuards stores the guard classes themselves on the controller.
    const guards = Reflect.getMetadata(
      '__guards__',
      EventLogController,
    ) as unknown[];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(PrivilegeGuard);
  });

  it('requires EVENT_LOG.VIEW on the list endpoint', () => {
    const reflector = new Reflector();
    const required = reflector.get<string[]>(
      REQUIRED_PRIVILEGES,
      EventLogController.prototype.list,
    );
    expect(required).toEqual(['EVENT_LOG.VIEW']);
  });

  it('requires EVENT_LOG.VIEW_DETAIL on the detail endpoint', () => {
    const reflector = new Reflector();
    const required = reflector.get<string[]>(
      REQUIRED_PRIVILEGES,
      EventLogController.prototype.detail,
    );
    expect(required).toEqual(['EVENT_LOG.VIEW_DETAIL']);
  });

  it('delegates list and detail to the service (read-only: no write methods exist)', async () => {
    const { controller, list, detail } = build();
    await expect(controller.list({ page: 2 })).resolves.toMatchObject({
      message: 'No Data',
    });
    expect(list).toHaveBeenCalledWith({ page: 2 });

    await expect(controller.detail('log-1')).resolves.toEqual({ id: 'log-1' });
    expect(detail).toHaveBeenCalledWith('log-1');

    const publicMethods = Object.getOwnPropertyNames(
      EventLogController.prototype,
    ).filter((name) => name !== 'constructor');
    expect(publicMethods.sort()).toEqual(['detail', 'list']);
  });
});
