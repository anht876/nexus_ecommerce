import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import {
  DEVICE_TOKEN_ENCRYPTION_KEY_ENV,
  decryptToken,
  encryptToken,
  resolveDeviceTokenEncryptionKey,
  sha256Token,
} from './token-encryption.js';

/**
 * Device token management (NEB-76). One user may own several devices; one
 * physical device (token) belongs to exactly ONE user at a time.
 *
 * Ownership: token_sha256 is UNIQUE globally, so registering a token that
 * already exists (device sold, shared family device, re-login) TRANSFERS the
 * row to the new user instead of inserting a second one — the previous user
 * stops receiving pushes on that device. userId is always supplied by the
 * caller from the verified JWT, never from the request body.
 *
 * At rest: only token_sha256 (lookup) and token_encrypted (AES-256-GCM) are
 * stored. Raw tokens leave this service exclusively through listForSend(),
 * in memory, on the way to the FCM client.
 */

export const DEVICE_TOKEN_PLATFORMS = ['ANDROID', 'IOS', 'WEB'] as const;
export type DeviceTokenPlatform = (typeof DEVICE_TOKEN_PLATFORMS)[number];

export interface RegisterDeviceTokenInput {
  token: string;
  platform: DeviceTokenPlatform;
}

export interface RegisteredDeviceToken {
  id: string;
  platform: DeviceTokenPlatform;
  createdAt: Date;
  /** True when this call created the row; false when it updated an existing one. */
  inserted: boolean;
  /** True when the token existed under a DIFFERENT user and moved to this one. */
  ownershipTransferred: boolean;
}

export interface DeviceTokenView {
  id: string;
  platform: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Internal-only shape: holds the decrypted token. Never log or serialize it. */
export interface SendableDeviceToken {
  id: string;
  tokenSha256: string;
  token: string;
}

interface RegisterRow {
  id: string;
  created_at: Date;
  inserted: boolean;
  previous_user_id: string | null;
}

interface TokenRow {
  id: string;
  token_sha256: string;
  token_encrypted: string;
}

/**
 * Normalizes a raw query result to its row array. This TypeORM version
 * returns `[rows, affectedCount]` for `DELETE ... RETURNING` / `UPDATE ...
 * RETURNING` but returns `rows` directly for `SELECT` and `INSERT ...
 * RETURNING`. Without this, `rows.length` on a DELETE is always 2 (the tuple
 * arity), never the number of deleted rows — a correctness bug for the
 * caller-owned delete check. SELECT results that happen to be a 2-element
 * array of objects are NOT mistaken for the tuple (first element is an object,
 * not an array).
 */
function resultRows(result: unknown): unknown[] {
  if (
    Array.isArray(result) &&
    result.length === 2 &&
    Array.isArray(result[0]) &&
    typeof result[1] === 'number'
  ) {
    return result[0];
  }
  return Array.isArray(result) ? result : [];
}

@Injectable()
export class DeviceTokensService {
  // DataSource must be a value import: emitDecoratorMetadata needs the
  // runtime class for NestJS constructor injection.
  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
  ) {}

  /**
   * Registers (or re-registers) a device token for the user. Idempotent for
   * the same (token, user): updates platform and re-encrypts under a fresh IV.
   * A token already owned by another user is transferred to this user.
   */
  async register(
    userId: string,
    input: RegisterDeviceTokenInput,
  ): Promise<RegisteredDeviceToken> {
    const token = input.token.trim();
    const key = resolveDeviceTokenEncryptionKey(
      this.config.get<string>(DEVICE_TOKEN_ENCRYPTION_KEY_ENV),
    );
    const tokenSha256 = sha256Token(token);
    const encrypted = encryptToken(token, key);
    const rows = (await this.db.query(
      `WITH existing AS (
         SELECT user_id AS previous_user_id
         FROM device_tokens
         WHERE token_sha256 = $1
       )
       INSERT INTO device_tokens (user_id, token_sha256, token_encrypted, platform)
       VALUES ($2, $1, $3, $4)
       ON CONFLICT (token_sha256) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             token_encrypted = EXCLUDED.token_encrypted,
             platform = EXCLUDED.platform,
             updated_at = now()
       RETURNING id,
                 created_at,
                 (xmax::text::bigint = 0) AS inserted,
                 (SELECT previous_user_id FROM existing) AS previous_user_id`,
      [tokenSha256, userId, encrypted, input.platform],
    )) as RegisterRow[];
    const row = rows[0];
    return {
      id: row.id,
      platform: input.platform,
      createdAt: row.created_at,
      inserted: row.inserted,
      ownershipTransferred:
        row.previous_user_id !== null && row.previous_user_id !== userId,
    };
  }

  /** The user's device metadata. Never includes token material. */
  async list(userId: string): Promise<DeviceTokenView[]> {
    const rows = (await this.db.query(
      `SELECT id, platform, created_at, updated_at
       FROM device_tokens
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC`,
      [userId],
    )) as Array<{
      id: string;
      platform: string;
      created_at: Date;
      updated_at: Date;
    }>;
    return rows.map((row) => ({
      id: row.id,
      platform: row.platform,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  /**
   * Decrypts the user's tokens for an actual send (dispatch only). When
   * onlySha256 is given, restricts the result to those hashes — used by the
   * retry path so NEB-77 re-sends ONLY to transiently failed devices.
   * Throws DeviceTokenEncryptionError when the key is missing/invalid or a
   * stored ciphertext cannot be decrypted.
   */
  async listForSend(
    userId: string,
    onlySha256?: ReadonlySet<string>,
  ): Promise<SendableDeviceToken[]> {
    const key = resolveDeviceTokenEncryptionKey(
      this.config.get<string>(DEVICE_TOKEN_ENCRYPTION_KEY_ENV),
    );
    const rows = (await this.db.query(
      `SELECT id, token_sha256, token_encrypted
       FROM device_tokens
       WHERE user_id = $1
       ORDER BY created_at, id`,
      [userId],
    )) as TokenRow[];
    return rows
      .map((row) => ({
        id: row.id,
        // char(64) is blank-padded by PostgreSQL; hashes are exactly 64.
        tokenSha256: row.token_sha256.trim(),
        encrypted: row.token_encrypted,
      }))
      .filter((row) => !onlySha256 || onlySha256.has(row.tokenSha256))
      .map((row) => ({
        id: row.id,
        tokenSha256: row.tokenSha256,
        token: decryptToken(row.encrypted, key),
      }));
  }

  /**
   * Unregisters one of the CALLER's devices. Returns false when the id does
   * not exist or belongs to another user (the controller maps that to 404:
   * other users' devices are not even acknowledged to exist).
   */
  async unregister(userId: string, id: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM device_tokens WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, userId],
    );
    return resultRows(result).length > 0;
  }

  /**
   * System cleanup after FCM CONFIRMED tokens are dead (UNREGISTERED /
   * INVALID_REGISTRATION_TOKEN per-token results). Not user-scoped: the
   * confirmation came from Firebase itself. Returns the number of rows
   * removed.
   */
  async removeBySha256Many(
    tokenSha256List: readonly string[],
  ): Promise<number> {
    if (tokenSha256List.length === 0) return 0;
    const result = await this.db.query(
      `DELETE FROM device_tokens WHERE token_sha256 = ANY ($1) RETURNING id`,
      [tokenSha256List],
    );
    return resultRows(result).length;
  }
}
