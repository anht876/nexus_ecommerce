import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { DeviceTokensService } from './device-tokens.service.js';
import {
  DeviceTokenEncryptionError,
  decryptToken,
  encryptToken,
  resolveDeviceTokenEncryptionKey,
  sha256Token,
} from './token-encryption.js';

const TEST_KEY_HEX =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const USER_A = 'aaaaaaaa-1111-4111-8111-111111111111';
const USER_B = 'bbbbbbbb-2222-4222-8222-222222222222';
const RAW_TOKEN = 'fcm-registration-token-value-0123456789';

interface Call {
  sql: string;
  params: unknown[];
}

function buildDb(rows: unknown[] = []) {
  const calls: Call[] = [];
  const db = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      // Mirror the real driver: this TypeORM version returns [rows, count]
      // for DELETE ... RETURNING but a bare rows array otherwise. The unit
      // tests must exercise the same shape resultRows() normalizes.
      if (/^\s*DELETE/i.test(sql)) return [rows, rows.length];
      return rows;
    }),
  } as unknown as DataSource;
  return { db, calls };
}

function buildConfig(env: Record<string, string> = {}): ConfigService {
  return { get: (key: string) => env[key] } as unknown as ConfigService;
}

const configuredEnv = { DEVICE_TOKEN_ENCRYPTION_KEY: TEST_KEY_HEX };

describe('DeviceTokensService', () => {
  describe('register', () => {
    it('stores sha256 + AES-GCM ciphertext, never the raw token', async () => {
      const { db, calls } = buildDb([
        {
          id: 'row-1',
          created_at: new Date('2026-11-05T00:00:00Z'),
          inserted: true,
          previous_user_id: null,
        },
      ]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      const result = await service.register(USER_A, {
        token: RAW_TOKEN,
        platform: 'ANDROID',
      });

      expect(result).toMatchObject({
        id: 'row-1',
        platform: 'ANDROID',
        inserted: true,
        ownershipTransferred: false,
      });
      const { sql, params } = calls[0];
      expect(sql).toContain('INSERT INTO device_tokens');
      expect(sql).toContain('ON CONFLICT (token_sha256) DO UPDATE');
      expect(sql).toContain('previous_user_id');
      expect(params[0]).toBe(sha256Token(RAW_TOKEN));
      expect(params[1]).toBe(USER_A);
      expect(params[3]).toBe('ANDROID');
      // Stored material is decryptable ciphertext, not the raw token.
      const stored = String(params[2]);
      expect(stored).not.toContain(RAW_TOKEN);
      expect(
        decryptToken(stored, resolveDeviceTokenEncryptionKey(TEST_KEY_HEX)),
      ).toBe(RAW_TOKEN);
    });

    it('reports ownership transfer when the token existed under another user', async () => {
      const { db } = buildDb([
        {
          id: 'row-1',
          created_at: new Date(),
          inserted: false,
          previous_user_id: USER_A,
        },
      ]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      const result = await service.register(USER_B, {
        token: RAW_TOKEN,
        platform: 'IOS',
      });

      expect(result.inserted).toBe(false);
      expect(result.ownershipTransferred).toBe(true);
    });

    it('re-registering the same token for the same user is not a transfer', async () => {
      const { db } = buildDb([
        {
          id: 'row-1',
          created_at: new Date(),
          inserted: false,
          previous_user_id: USER_A,
        },
      ]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      const result = await service.register(USER_A, {
        token: ` ${RAW_TOKEN} `, // trimmed before hashing
        platform: 'ANDROID',
      });

      expect(result.ownershipTransferred).toBe(false);
      expect(result.inserted).toBe(false);
    });

    it('refuses to touch the DB when the encryption key is missing', async () => {
      const { db, calls } = buildDb([]);
      const service = new DeviceTokensService(db, buildConfig({}));

      await expect(
        service.register(USER_A, { token: RAW_TOKEN, platform: 'WEB' }),
      ).rejects.toMatchObject({
        errorCode: 'DEVICE_TOKEN_ENCRYPTION_NOT_CONFIGURED',
      });
      expect(calls).toHaveLength(0);
    });
  });

  describe('listForSend', () => {
    const key = resolveDeviceTokenEncryptionKey(TEST_KEY_HEX);

    function tokenRow(id: string, token: string, sha = sha256Token(token)) {
      return {
        id,
        token_sha256: sha,
        token_encrypted: encryptToken(token, key),
      };
    }

    it('decrypts the user tokens', async () => {
      const { db } = buildDb([
        tokenRow('d1', 'token-1'),
        tokenRow('d2', 'token-2'),
      ]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      const result = await service.listForSend(USER_A);

      expect(result.map((entry) => entry.token)).toEqual([
        'token-1',
        'token-2',
      ]);
      expect(result[0].tokenSha256).toBe(sha256Token('token-1'));
    });

    it('restricts to the given sha256 set (retry deduplication)', async () => {
      const { db } = buildDb([
        tokenRow('d1', 'token-1'),
        tokenRow('d2', 'token-2'),
      ]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      const result = await service.listForSend(
        USER_A,
        new Set([sha256Token('token-2')]),
      );

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('d2');
    });

    it('trims bpchar padding from char(64) hashes', async () => {
      const { db } = buildDb([
        {
          id: 'd1',
          token_sha256: `${sha256Token('token-1')}  `,
          token_encrypted: encryptToken('token-1', key),
        },
      ]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      const result = await service.listForSend(
        USER_A,
        new Set([sha256Token('token-1')]),
      );

      expect(result).toHaveLength(1);
      expect(result[0].tokenSha256).toBe(sha256Token('token-1'));
    });

    it('fails loudly when a stored ciphertext cannot be decrypted', async () => {
      const { db } = buildDb([
        {
          id: 'd1',
          token_sha256: sha256Token('t'),
          token_encrypted: 'not-valid-payload',
        },
      ]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      await expect(service.listForSend(USER_A)).rejects.toBeInstanceOf(
        DeviceTokenEncryptionError,
      );
    });
  });

  describe('unregister', () => {
    it('deletes only the caller-owned row', async () => {
      const { db, calls } = buildDb([{ id: 'd1' }]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      await expect(service.unregister(USER_A, 'd1')).resolves.toBe(true);
      expect(calls[0].sql).toContain('DELETE FROM device_tokens');
      expect(calls[0].sql).toContain('id = $1 AND user_id = $2');
      expect(calls[0].params).toEqual(['d1', USER_A]);
    });

    it('returns false when nothing was deleted (foreign or unknown id)', async () => {
      const { db } = buildDb([]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      await expect(service.unregister(USER_A, 'd-other')).resolves.toBe(false);
    });
  });

  describe('removeBySha256Many', () => {
    it('is a no-op for an empty list', async () => {
      const { db, calls } = buildDb([]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      await expect(service.removeBySha256Many([])).resolves.toBe(0);
      expect(calls).toHaveLength(0);
    });

    it('deletes by sha256 (system cleanup, not user-scoped)', async () => {
      const { db, calls } = buildDb([{ id: 'd1' }]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      await expect(service.removeBySha256Many(['sha-a'])).resolves.toBe(1);
      expect(calls[0].sql).toContain('DELETE FROM device_tokens');
      expect(calls[0].sql).toContain('token_sha256 = ANY ($1)');
      expect(calls[0].params).toEqual([['sha-a']]);
    });
  });

  describe('list', () => {
    it('returns metadata only, never token material', async () => {
      const { db } = buildDb([
        {
          id: 'd1',
          platform: 'WEB',
          created_at: new Date('2026-11-05T01:00:00Z'),
          updated_at: new Date('2026-11-05T02:00:00Z'),
        },
      ]);
      const service = new DeviceTokensService(db, buildConfig(configuredEnv));

      const result = await service.list(USER_A);

      expect(result).toEqual([
        {
          id: 'd1',
          platform: 'WEB',
          createdAt: new Date('2026-11-05T01:00:00Z'),
          updatedAt: new Date('2026-11-05T02:00:00Z'),
        },
      ]);
      expect(JSON.stringify(result)).not.toContain('token_encrypted');
    });
  });
});
