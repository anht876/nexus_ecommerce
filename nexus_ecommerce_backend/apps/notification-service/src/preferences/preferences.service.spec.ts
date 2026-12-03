import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import {
  MANDATORY_NOTIFICATION_TYPES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
} from './preference.constants.js';
import { PreferencesService } from './preferences.service.js';

const USER_ID = '2f1c1f0e-6f1b-4b1e-8b3e-0c0b6a5f4e3d';
const EXPECTED_ROWS = NOTIFICATION_TYPES.length * NOTIFICATION_CHANNELS.length;

interface Call {
  sql: string;
  params: unknown[];
}

function buildDb(options: {
  selectRows?: unknown[];
  insertResult?: unknown[];
}) {
  const rootCalls: Call[] = [];
  const managerCalls: Call[] = [];
  const txManagerCalls: Call[] = [];

  // A real DataSource treats `query` and `manager.query` identically, so the
  // mock routes both through one SQL-aware handler: INSERT/UPSERT statements
  // return insertResult, SELECT statements return selectRows. This lets the
  // same fake back ensureDefaults (INSERT), getPreferences (SELECT via query)
  // and canSend (SELECT via manager.query) without over-segmenting the mock.
  const runQuery = (
    sink: Call[],
    sql: string,
    params: unknown[],
  ): unknown[] => {
    sink.push({ sql, params });
    const isInsert = /^\s*INSERT/i.test(sql);
    return (isInsert ? options.insertResult : options.selectRows) ?? [];
  };

  const txManager = {
    query: vi.fn(async (sql: string, params: unknown[] = []) =>
      runQuery(txManagerCalls, sql, params),
    ),
  };
  const db = {
    query: vi.fn(async (sql: string, params: unknown[] = []) =>
      runQuery(rootCalls, sql, params),
    ),
    manager: {
      query: vi.fn(async (sql: string, params: unknown[] = []) =>
        runQuery(managerCalls, sql, params),
      ),
    },
    transaction: vi.fn(async (work: (manager: unknown) => Promise<void>) => {
      await work(txManager);
    }),
  } as unknown as DataSource;
  return { db, rootCalls, managerCalls, txManagerCalls };
}

function buildConfig(env: Record<string, string> = {}): ConfigService {
  return {
    get: (key: string) => env[key],
  } as unknown as ConfigService;
}

function row(type: string, channel: string, enabled: boolean) {
  return { notification_type: type, channel, enabled };
}

describe('PreferencesService', () => {
  let env: Record<string, string>;

  beforeEach(() => {
    // SRS defaults: everything enabled.
    env = {
      TRANSACTIONAL_NOTIFICATION_MANDATORY: 'true',
      EMAIL_NOTIFICATION_ENABLED: 'true',
      PUSH_NOTIFICATION_ENABLED: 'true',
    };
  });

  describe('ensureDefaults', () => {
    it('inserts the full (type x channel) matrix with ON CONFLICT DO NOTHING', async () => {
      const built = buildDb({ insertResult: [{ id: 'r' }] });
      const service = new PreferencesService(built.db, buildConfig(env));

      const result = await service.ensureDefaults(USER_ID);

      expect(result.inserted).toBe(1);
      expect(built.managerCalls).toHaveLength(1);
      const { sql, params } = built.managerCalls[0];
      expect(sql).toContain('INSERT INTO notification_preferences');
      // The non-overwrite guarantee: seeding must never update existing rows.
      expect(sql).toContain(
        'ON CONFLICT (user_id, notification_type, channel) DO NOTHING',
      );
      expect(sql).not.toContain('DO UPDATE');
      expect(params).toHaveLength(EXPECTED_ROWS * 3);
      expect(params[0]).toBe(USER_ID);
      expect(params.slice(0, 3)).toEqual([USER_ID, 'ORDER', 'EMAIL']);
    });

    it('runs inside the caller transaction when a manager is given', async () => {
      const built = buildDb({});
      const service = new PreferencesService(built.db, buildConfig(env));
      const manager = {
        query: vi.fn(async () => []),
      } as unknown as EntityManager;

      await service.ensureDefaults(USER_ID, manager);

      expect(manager.query).toHaveBeenCalledTimes(1);
      expect(built.managerCalls).toHaveLength(0);
    });
  });

  describe('getPreferences', () => {
    it('lazily seeds defaults then returns the full matrix', async () => {
      const built = buildDb({
        selectRows: [row('AUCTION_ACTIVITY', 'PUSH', false)],
      });
      const service = new PreferencesService(built.db, buildConfig(env));

      const view = await service.getPreferences(USER_ID);

      // Lazy initialization ran before the select.
      expect(built.managerCalls[0].sql).toContain('DO NOTHING');
      expect(view.preferences).toHaveLength(EXPECTED_ROWS);
      expect(view.userId).toBe(USER_ID);
      expect(view.transactionalMandatory).toBe(true);
      expect(view.mandatoryTypes).toEqual(MANDATORY_NOTIFICATION_TYPES);
      expect(view.channels).toEqual({ EMAIL: true, PUSH: true });

      const disabled = view.preferences.find(
        (item) => item.type === 'AUCTION_ACTIVITY' && item.channel === 'PUSH',
      );
      expect(disabled).toMatchObject({ enabled: false, mandatory: false });
      // Missing rows fall back to the default: enabled.
      const missing = view.preferences.find(
        (item) => item.type === 'SHIPPING' && item.channel === 'EMAIL',
      );
      expect(missing).toMatchObject({ enabled: true, mandatory: false });
    });

    it('reports mandatory types as enabled and mandatory while enforced', async () => {
      const built = buildDb({ selectRows: [] });
      const service = new PreferencesService(built.db, buildConfig(env));

      const view = await service.getPreferences(USER_ID);
      for (const type of MANDATORY_NOTIFICATION_TYPES) {
        for (const channel of NOTIFICATION_CHANNELS) {
          expect(
            view.preferences.find(
              (item) => item.type === type && item.channel === channel,
            ),
          ).toMatchObject({ enabled: true, mandatory: true });
        }
      }
    });

    it('exposes global channel switches as off when the flags are false', async () => {
      env.PUSH_NOTIFICATION_ENABLED = 'false';
      const built = buildDb({ selectRows: [] });
      const service = new PreferencesService(built.db, buildConfig(env));

      const view = await service.getPreferences(USER_ID);
      expect(view.channels).toEqual({ EMAIL: true, PUSH: false });
    });
  });

  describe('updatePreferences', () => {
    it('rejects disabling a mandatory type with 400 and writes nothing', async () => {
      const built = buildDb({});
      const service = new PreferencesService(built.db, buildConfig(env));

      const attempt = service.updatePreferences(USER_ID, [
        { type: 'AUCTION_ACTIVITY', channel: 'PUSH', enabled: false },
        { type: 'ORDER', channel: 'EMAIL', enabled: false },
      ]);

      await expect(attempt).rejects.toThrow(BadRequestException);
      await attempt.catch((error: BadRequestException) => {
        const body = error.getResponse() as Record<string, unknown>;
        expect(body.code).toBe('MANDATORY_PREFERENCE_NOT_DISABLEABLE');
        expect(body.details).toEqual({
          rejected: [{ type: 'ORDER', channel: 'EMAIL' }],
        });
      });
      // Atomic all-or-nothing: no transaction, no insert, no select.
      expect(built.db.transaction).not.toHaveBeenCalled();
      expect(built.managerCalls).toHaveLength(0);
      expect(built.rootCalls).toHaveLength(0);
    });

    it('rejects duplicate (type, channel) items with 400 and writes nothing', async () => {
      const built = buildDb({});
      const service = new PreferencesService(built.db, buildConfig(env));

      const attempt = service.updatePreferences(USER_ID, [
        { type: 'SHIPPING', channel: 'EMAIL', enabled: false },
        { type: 'SHIPPING', channel: 'EMAIL', enabled: true },
      ]);

      await expect(attempt).rejects.toThrow(BadRequestException);
      await attempt.catch((error: BadRequestException) => {
        expect((error.getResponse() as Record<string, unknown>).code).toBe(
          'DUPLICATE_PREFERENCE_ITEM',
        );
      });
      expect(built.db.transaction).not.toHaveBeenCalled();
    });

    it('allows disabling a mandatory type when the mandatory flag is off', async () => {
      env.TRANSACTIONAL_NOTIFICATION_MANDATORY = 'false';
      const built = buildDb({ selectRows: [] });
      const service = new PreferencesService(built.db, buildConfig(env));

      const view = await service.updatePreferences(USER_ID, [
        { type: 'ORDER', channel: 'EMAIL', enabled: false },
      ]);

      expect(built.db.transaction).toHaveBeenCalledTimes(1);
      expect(view.transactionalMandatory).toBe(false);
      expect(view.mandatoryTypes).toEqual([]);
    });

    it('applies a partial update atomically: seed + upsert per item, then returns the matrix', async () => {
      const built = buildDb({ selectRows: [] });
      const service = new PreferencesService(built.db, buildConfig(env));

      await service.updatePreferences(USER_ID, [
        { type: 'AUCTION_ACTIVITY', channel: 'PUSH', enabled: false },
        { type: 'SHIPPING', channel: 'EMAIL', enabled: true },
      ]);

      expect(built.db.transaction).toHaveBeenCalledTimes(1);
      // Inside the transaction: 1 seeding insert + 2 upserts.
      expect(built.txManagerCalls).toHaveLength(3);
      expect(built.txManagerCalls[0].sql).toContain('DO NOTHING');
      for (const call of built.txManagerCalls.slice(1)) {
        expect(call.sql).toContain(
          'ON CONFLICT (user_id, notification_type, channel)',
        );
        expect(call.sql).toContain('DO UPDATE SET enabled = EXCLUDED.enabled');
      }
      expect(built.txManagerCalls[1].params).toEqual([
        USER_ID,
        'AUCTION_ACTIVITY',
        'PUSH',
        false,
      ]);
      // Only the submitted combinations are written (partial semantics).
      expect(built.txManagerCalls[2].params).toEqual([
        USER_ID,
        'SHIPPING',
        'EMAIL',
        true,
      ]);
      // Final read for the response.
      expect(built.rootCalls).toHaveLength(1);
      expect(built.rootCalls[0].sql).toContain('FROM notification_preferences');
    });
  });

  describe('canSend (policy order)', () => {
    it('returns false when the global channel switch is off, even for mandatory types', async () => {
      env.EMAIL_NOTIFICATION_ENABLED = 'false';
      const built = buildDb({});
      const service = new PreferencesService(built.db, buildConfig(env));

      await expect(
        service.canSend({ userId: USER_ID, type: 'ORDER', channel: 'EMAIL' }),
      ).resolves.toBe(false);
      // Operational switch short-circuits before any DB read.
      expect(built.managerCalls).toHaveLength(0);
    });

    it('returns true for a mandatory type without reading preferences', async () => {
      const built = buildDb({});
      const service = new PreferencesService(built.db, buildConfig(env));

      await expect(
        service.canSend({ userId: USER_ID, type: 'PAYMENT', channel: 'PUSH' }),
      ).resolves.toBe(true);
      expect(built.managerCalls).toHaveLength(0);
    });

    it('returns true when no preference row exists (default enabled)', async () => {
      const built = buildDb({ selectRows: [] });
      const service = new PreferencesService(built.db, buildConfig(env));

      await expect(
        service.canSend({
          userId: USER_ID,
          type: 'AUCTION_ACTIVITY',
          channel: 'EMAIL',
        }),
      ).resolves.toBe(true);
      expect(built.managerCalls).toHaveLength(1);
      expect(built.managerCalls[0].sql).toContain(
        'FROM notification_preferences',
      );
    });

    it('honors a disabled optional preference and an enabled one', async () => {
      const disabledDb = buildDb({ selectRows: [{ enabled: false }] });
      const disabledService = new PreferencesService(
        disabledDb.db,
        buildConfig(env),
      );
      await expect(
        disabledService.canSend({
          userId: USER_ID,
          type: 'SHIPPING',
          channel: 'PUSH',
        }),
      ).resolves.toBe(false);

      const enabledDb = buildDb({ selectRows: [{ enabled: true }] });
      const enabledService = new PreferencesService(
        enabledDb.db,
        buildConfig(env),
      );
      await expect(
        enabledService.canSend({
          userId: USER_ID,
          type: 'SHIPPING',
          channel: 'PUSH',
        }),
      ).resolves.toBe(true);
    });

    it('honors the user opt-out for ORDER when the mandatory flag is off', async () => {
      env.TRANSACTIONAL_NOTIFICATION_MANDATORY = 'false';
      const built = buildDb({ selectRows: [{ enabled: false }] });
      const service = new PreferencesService(built.db, buildConfig(env));

      await expect(
        service.canSend({ userId: USER_ID, type: 'ORDER', channel: 'EMAIL' }),
      ).resolves.toBe(false);
    });

    it('reads through the caller transaction manager when provided', async () => {
      const built = buildDb({});
      const service = new PreferencesService(built.db, buildConfig(env));
      const manager = {
        query: vi.fn(async () => [{ enabled: false }]),
      } as unknown as EntityManager;

      await expect(
        service.canSend(
          { userId: USER_ID, type: 'ACCOUNT', channel: 'PUSH' },
          manager,
        ),
      ).resolves.toBe(false);
      expect(manager.query).toHaveBeenCalledTimes(1);
      expect(built.managerCalls).toHaveLength(0);
    });
  });
});
