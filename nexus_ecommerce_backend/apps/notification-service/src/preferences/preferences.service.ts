import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
import {
  ENV_CHANNEL_ENABLED,
  ENV_TRANSACTIONAL_NOTIFICATION_MANDATORY,
  MANDATORY_NOTIFICATION_TYPES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
  envFlagEnabled,
  isMandatoryType,
  type NotificationChannel,
  type NotificationType,
} from './preference.constants.js';

export interface PreferenceItem {
  type: NotificationType;
  channel: NotificationChannel;
  enabled: boolean;
  /** True when the type is transactional and cannot be disabled by the user. */
  mandatory: boolean;
}

export interface PreferencesView {
  userId: string;
  /** Current value of TRANSACTIONAL_NOTIFICATION_MANDATORY. */
  transactionalMandatory: boolean;
  mandatoryTypes: readonly NotificationType[];
  /** Operational channel switches (EMAIL/PUSH_NOTIFICATION_ENABLED). */
  channels: Record<NotificationChannel, boolean>;
  preferences: PreferenceItem[];
}

/** One item of a PUT /notification-preferences request. */
export interface PreferenceUpdateItem {
  type: NotificationType;
  channel: NotificationChannel;
  enabled: boolean;
}

export interface CanSendQuery {
  userId: string;
  type: NotificationType;
  channel: NotificationChannel;
}

interface PreferenceRow {
  notification_type: string;
  channel: string;
  enabled: boolean;
}

/**
 * Notification preferences (NEB-74).
 *
 * Defaults: every (type x channel) combination starts enabled. Defaults are
 * materialized by the UserRegistered handler and lazily on the first GET, and
 * are ALWAYS inserted with ON CONFLICT DO NOTHING: seeding never overwrites a
 * preference the user has already changed (event redelivery and concurrent
 * GETs are safe).
 *
 * Policy order used by canSend (shared with NEB-73/NEB-76):
 *   1. global channel switch off -> false, even for mandatory types;
 *   2. mandatory type (while TRANSACTIONAL_NOTIFICATION_MANDATORY=true) ->
 *      true, ignoring the user's opt-out;
 *   3. no row -> true (default enabled);
 *   4. otherwise the stored preference.
 *
 * Updates are partial (only the submitted combinations change) and atomic:
 * if any item tries to disable a mandatory type the whole request is rejected
 * with 400 and NOTHING is written.
 */
@Injectable()
export class PreferencesService {
  // DataSource must be a value import: emitDecoratorMetadata needs the
  // runtime class for NestJS constructor injection.
  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
  ) {}

  /** True while TRANSACTIONAL_NOTIFICATION_MANDATORY is not "false". */
  isMandatoryEnforced(): boolean {
    return envFlagEnabled(
      this.config.get<string>(ENV_TRANSACTIONAL_NOTIFICATION_MANDATORY),
    );
  }

  /** Operational switch for a channel; off only when the flag is "false". */
  isChannelGloballyEnabled(channel: NotificationChannel): boolean {
    return envFlagEnabled(
      this.config.get<string>(ENV_CHANNEL_ENABLED[channel]),
    );
  }

  /** Mandatory types under the current configuration ([] when the flag is off). */
  mandatoryTypes(): readonly NotificationType[] {
    return this.isMandatoryEnforced() ? MANDATORY_NOTIFICATION_TYPES : [];
  }

  /**
   * Inserts every missing (type x channel) preference for the user as
   * enabled=true. ON CONFLICT DO NOTHING: existing rows are NEVER touched, so
   * a user's disabled preference survives redelivered UserRegistered events
   * and concurrent lazy initialization.
   */
  async ensureDefaults(
    userId: string,
    manager?: EntityManager,
  ): Promise<{ inserted: number }> {
    const runner = manager ?? this.db.manager;
    const values: Array<[string, string, string]> = [];
    for (const type of NOTIFICATION_TYPES) {
      for (const channel of NOTIFICATION_CHANNELS) {
        values.push([userId, type, channel]);
      }
    }
    // Multi-row VALUES built from parameter placeholders only (no string
    // interpolation of inputs).
    const placeholders = values
      .map(
        (_, index) =>
          `($${index * 3 + 1}, $${index * 3 + 2}, $${index * 3 + 3}, true)`,
      )
      .join(', ');
    const parameters = values.flat();
    const rows = (await runner.query(
      `INSERT INTO notification_preferences (user_id, notification_type, channel, enabled)
       VALUES ${placeholders}
       ON CONFLICT (user_id, notification_type, channel) DO NOTHING
       RETURNING id`,
      parameters,
    )) as unknown[];
    return { inserted: rows.length };
  }

  /**
   * Full preference matrix of one user. Lazily materializes defaults first so
   * users created before the UserRegistered handler ran (or while the
   * consumer was disabled) still get their rows.
   */
  async getPreferences(userId: string): Promise<PreferencesView> {
    await this.ensureDefaults(userId);
    const rows = (await this.db.query(
      `SELECT notification_type, channel, enabled
       FROM notification_preferences
       WHERE user_id = $1
       ORDER BY notification_type, channel`,
      [userId],
    )) as PreferenceRow[];
    return this.toView(userId, rows);
  }

  /**
   * Partial, atomic update. Rejects with 400 (writing nothing) when:
   * - the payload contains duplicate (type, channel) items;
   * - TRANSACTIONAL_NOTIFICATION_MANDATORY is on and any item disables a
   *   mandatory type.
   */
  async updatePreferences(
    userId: string,
    items: readonly PreferenceUpdateItem[],
  ): Promise<PreferencesView> {
    this.assertNoDuplicates(items);
    const rejected = this.rejectedMandatoryDisables(items);
    if (rejected.length > 0) {
      throw new BadRequestException({
        code: 'MANDATORY_PREFERENCE_NOT_DISABLEABLE',
        message:
          'Transactional (order and payment) notifications cannot be disabled while TRANSACTIONAL_NOTIFICATION_MANDATORY is on. No change was saved.',
        details: { rejected },
      });
    }

    await this.db.transaction(async (manager) => {
      // Seed first so the upsert below cannot race a missing-row insert.
      await this.ensureDefaults(userId, manager);
      for (const item of items) {
        await manager.query(
          `INSERT INTO notification_preferences (user_id, notification_type, channel, enabled)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id, notification_type, channel)
           DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()`,
          [userId, item.type, item.channel, item.enabled],
        );
      }
    });

    const rows = (await this.db.query(
      `SELECT notification_type, channel, enabled
       FROM notification_preferences
       WHERE user_id = $1
       ORDER BY notification_type, channel`,
      [userId],
    )) as PreferenceRow[];
    return this.toView(userId, rows);
  }

  /**
   * Single entry point answering "may this notification be sent to this user
   * on this channel?". Shared by NEB-73 (rules) and NEB-76 (routing).
   * Read-only: never creates preference rows. Policy order documented on the
   * class. An optional manager lets callers read inside their transaction.
   */
  async canSend(
    query: CanSendQuery,
    manager?: EntityManager,
  ): Promise<boolean> {
    if (!this.isChannelGloballyEnabled(query.channel)) return false;
    if (this.isMandatoryEnforced() && isMandatoryType(query.type)) return true;
    const runner = manager ?? this.db.manager;
    const rows = (await runner.query(
      `SELECT enabled FROM notification_preferences
       WHERE user_id = $1 AND notification_type = $2 AND channel = $3
       LIMIT 1`,
      [query.userId, query.type, query.channel],
    )) as Array<{ enabled: boolean }>;
    if (rows.length === 0) return true; // default enabled
    return rows[0].enabled;
  }

  private assertNoDuplicates(items: readonly PreferenceUpdateItem[]): void {
    const seen = new Set<string>();
    const duplicates: Array<{ type: string; channel: string }> = [];
    for (const item of items) {
      const key = `${item.type}:${item.channel}`;
      if (seen.has(key))
        duplicates.push({ type: item.type, channel: item.channel });
      seen.add(key);
    }
    if (duplicates.length > 0) {
      throw new BadRequestException({
        code: 'DUPLICATE_PREFERENCE_ITEM',
        message:
          'Each (type, channel) combination may appear at most once per request. No change was saved.',
        details: { duplicates },
      });
    }
  }

  private rejectedMandatoryDisables(
    items: readonly PreferenceUpdateItem[],
  ): Array<{ type: string; channel: string }> {
    if (!this.isMandatoryEnforced()) return [];
    return items
      .filter((item) => !item.enabled && isMandatoryType(item.type))
      .map((item) => ({ type: item.type, channel: item.channel }));
  }

  private toView(
    userId: string,
    rows: readonly PreferenceRow[],
  ): PreferencesView {
    const enforced = this.isMandatoryEnforced();
    const stored = new Map(
      rows.map((row) => [
        `${row.notification_type}:${row.channel}`,
        row.enabled,
      ]),
    );
    const preferences: PreferenceItem[] = [];
    for (const type of NOTIFICATION_TYPES) {
      for (const channel of NOTIFICATION_CHANNELS) {
        const mandatory = enforced && isMandatoryType(type);
        preferences.push({
          type,
          channel,
          // Missing rows fall back to the default (enabled), except that a
          // mandatory type is always reported enabled while enforced.
          enabled: mandatory
            ? true
            : (stored.get(`${type}:${channel}`) ?? true),
          mandatory,
        });
      }
    }
    return {
      userId,
      transactionalMandatory: enforced,
      mandatoryTypes: this.mandatoryTypes(),
      channels: {
        EMAIL: this.isChannelGloballyEnabled('EMAIL'),
        PUSH: this.isChannelGloballyEnabled('PUSH'),
      },
      preferences,
    };
  }
}
