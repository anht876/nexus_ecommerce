import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
import { DeviceTokenEncryptionError } from '../device-tokens/token-encryption.js';
import { DeviceTokensService } from '../device-tokens/device-tokens.service.js';
import type {
  ChannelSendResult,
  ChannelTarget,
} from './channel-adapter.interface.js';
import { ChannelAdapterRegistry } from './channel-registry.js';
import {
  attemptDetailSummary,
  attemptStatusFor,
  classificationFor,
  countDeviceResults,
  firstErrorCode,
  notificationStatusFor,
  type AttemptClassification,
  type AttemptStatus,
} from './dispatch-policy.js';
import { classifyDeliveryErrorCode } from './delivery-error-classifier.js';

/**
 * Notification dispatch (NEB-76): sends one notification row through its
 * channel adapter and records the outcome in delivery_attempts (+
 * delivery_attempt_devices per target), updating notifications.status.
 *
 * Concurrency contract — dispatch is two-phase around the network call:
 * - tx1 (claim): locks the notification row (SELECT ... FOR UPDATE) so
 *   concurrent dispatches serialize; skips TERMINAL notifications (SENT /
 *   FAILED); skips while another attempt is still PENDING (in flight —
 *   a second dispatcher must never create a parallel attempt or re-send);
 *   assigns attempt_no = MAX(attempt_no) + 1 INSIDE the same transaction, so
 *   uq_delivery_attempts_notification_attempt cannot be violated; inserts
 *   the attempt as PENDING and commits BEFORE any network I/O.
 * - send: adapter call outside any transaction (no DB lock held during FCM
 *   HTTP calls).
 * - tx2 (finalize): writes per-device results, updates the attempt and the
 *   notification status.
 * A crash between the phases leaves a PENDING attempt; reclaiming stale
 * in-flight attempts is NEB-77's job (retry scheduler). The retry cap
 * (NOTIFICATION_RETRY_LIMIT, SRS default 3) is enforced HERE (NEB-75): the
 * claim transaction refuses any attempt beyond the cap, records a FAILED
 * RETRY_LIMIT_EXCEEDED marker and terminates the notification — so no fourth
 * send can happen no matter who calls dispatch (NEB-77 only schedules the
 * retries). Delivery is at-least-once system-wide: two
 * truly-simultaneous dispatch calls cannot both send (the claim serializes
 * them), but a stale-attempt reclaim could re-send — accepted semantics.
 *
 * Retry deduplication (NEB-77 contract): a retry targets ONLY the devices
 * whose LATEST per-device result is FAILED with a transient error code and
 * whose token row still exists. Devices already SENT for this notification
 * are never re-sent to; permanent failures (dead tokens, removed rows) are
 * dropped from the target set. When nothing retryable remains, dispatch
 * resolves the notification without creating an attempt: SENT if any device
 * ever received it, else FAILED.
 *
 * Status semantics: notifications.status SENT means the provider ACCEPTED
 * the delivery (provider acceptance, not a receipt confirmation); PENDING
 * means transient failures remain for NEB-77; FAILED is terminal-permanent.
 * DELIVERED / BOUNCED are set only by the email webhook (NEB-75) and are
 * terminal for dispatch as well.
 */

export type DispatchOutcomeStatus =
  | 'SENT'
  | 'PENDING_RETRY'
  | 'FAILED'
  | 'SKIPPED_TERMINAL'
  | 'SKIPPED_IN_FLIGHT'
  | 'RETRY_LIMIT_EXCEEDED'
  | 'RESOLVED_WITHOUT_SEND';

/** Terminal notifications.status values: dispatch never sends these again. */
export const TERMINAL_NOTIFICATION_STATUSES: ReadonlySet<string> = new Set([
  'SENT',
  'FAILED',
  // Set by the email webhook (NEB-75) after provider acceptance.
  'DELIVERED',
  'BOUNCED',
]);

export interface DispatchOutcome {
  status: DispatchOutcomeStatus;
  attemptNo: number | null;
  /** notifications.status after the call. */
  notificationStatus: 'PENDING' | 'SENT' | 'FAILED' | 'DELIVERED' | 'BOUNCED';
  /** transient/permanent classification of the attempt, for NEB-77. */
  classification: AttemptClassification;
  errorCode: string | null;
}

/**
 * Retry cap (NEB-75): at most NOTIFICATION_RETRY_LIMIT SEND attempts per
 * notification (SRS default 3). Dispatch enforces the cap itself so it holds
 * no matter who triggers a retry (NEB-77 owns only the scheduler that calls
 * dispatch again). The blocked attempt is recorded as a FAILED marker row
 * with RETRY_LIMIT_EXCEEDED (audit trail) WITHOUT any adapter call.
 */
export const DEFAULT_NOTIFICATION_RETRY_LIMIT = 3;

export function notificationRetryLimit(config: ConfigService): number {
  const raw = config.get<string>('NOTIFICATION_RETRY_LIMIT');
  const parsed = raw === undefined ? NaN : Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 1
    ? parsed
    : DEFAULT_NOTIFICATION_RETRY_LIMIT;
}

export class NotificationNotFoundError extends Error {
  public readonly code = 'NOTIFICATION_NOT_FOUND';
  constructor(notificationId: string) {
    super(`Notification ${notificationId} was not found.`);
    this.name = 'NotificationNotFoundError';
  }
}

interface NotificationDispatchRow {
  id: string;
  user_id: string | null;
  type: string;
  channel: string;
  status: string;
  title: string | null;
  content: string;
  trace_id: string | null;
}

type Claim =
  | {
      kind: 'SKIPPED_TERMINAL';
      status: 'SENT' | 'FAILED' | 'DELIVERED' | 'BOUNCED';
    }
  | { kind: 'SKIPPED_IN_FLIGHT' }
  | { kind: 'RETRY_LIMIT_EXCEEDED'; attemptNo: number }
  | { kind: 'RESOLVED_WITHOUT_SEND'; status: 'SENT' | 'FAILED' }
  | {
      kind: 'CLAIMED';
      notification: NotificationDispatchRow;
      attemptNo: number;
      attemptId: string;
      retrySha256: ReadonlySet<string> | null;
    };

/**
 * What the send phase produced: either the adapter's per-target results, or
 * an aggregate failure that happened before any per-target send (missing
 * adapter, missing configuration, no targets, unexpected throw).
 */
type SendOutcome =
  | { kind: 'RESULT'; result: ChannelSendResult }
  | { kind: 'AGGREGATE'; errorCode: string; detail?: string };

@Injectable()
export class NotificationDispatchService {
  // DataSource must be a value import: emitDecoratorMetadata needs the
  // runtime class for NestJS constructor injection.
  constructor(
    private readonly db: DataSource,
    private readonly registry: ChannelAdapterRegistry,
    private readonly deviceTokens: DeviceTokensService,
    private readonly config: ConfigService,
  ) {}

  async dispatch(notificationId: string): Promise<DispatchOutcome> {
    const claim = await this.claimAttempt(notificationId);
    switch (claim.kind) {
      case 'SKIPPED_TERMINAL':
        return {
          status: 'SKIPPED_TERMINAL',
          attemptNo: null,
          notificationStatus: claim.status,
          classification: null,
          errorCode: null,
        };
      case 'SKIPPED_IN_FLIGHT':
        return {
          status: 'SKIPPED_IN_FLIGHT',
          attemptNo: null,
          notificationStatus: 'PENDING',
          classification: null,
          errorCode: null,
        };
      case 'RETRY_LIMIT_EXCEEDED':
        return {
          status: 'RETRY_LIMIT_EXCEEDED',
          attemptNo: claim.attemptNo,
          notificationStatus: 'FAILED',
          classification: 'permanent',
          errorCode: 'RETRY_LIMIT_EXCEEDED',
        };
      case 'RESOLVED_WITHOUT_SEND':
        return {
          status: 'RESOLVED_WITHOUT_SEND',
          attemptNo: null,
          notificationStatus: claim.status,
          classification: claim.status === 'FAILED' ? 'permanent' : null,
          errorCode: null,
        };
      case 'CLAIMED':
        break;
    }

    let outcome: SendOutcome;
    try {
      outcome = await this.executeSend(claim);
    } catch (error) {
      // Unexpected adapter failure (network stack, bug): recorded as
      // ADAPTER_ERROR, classified transient by the unknown-code policy; the
      // notification stays PENDING for NEB-77.
      outcome = {
        kind: 'AGGREGATE',
        errorCode: 'ADAPTER_ERROR',
        detail: maskDeliveryErrorDetail(
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : String(error),
        ),
      };
    }
    return this.finalize(claim, outcome);
  }

  /** tx1: lock, skip-check, attempt_no assignment, PENDING attempt insert. */
  private async claimAttempt(notificationId: string): Promise<Claim> {
    return this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT id, user_id, type, channel, status, title, content, trace_id
         FROM notifications
         WHERE id = $1
         FOR UPDATE`,
        [notificationId],
      )) as NotificationDispatchRow[];
      if (rows.length === 0)
        throw new NotificationNotFoundError(notificationId);
      const notification = rows[0];
      if (TERMINAL_NOTIFICATION_STATUSES.has(notification.status)) {
        return {
          kind: 'SKIPPED_TERMINAL',
          status: notification.status as
            'SENT' | 'FAILED' | 'DELIVERED' | 'BOUNCED',
        };
      }
      const inFlight = (await manager.query(
        `SELECT id FROM delivery_attempts
         WHERE notification_id = $1 AND status = 'PENDING'
         LIMIT 1`,
        [notificationId],
      )) as unknown[];
      if (inFlight.length > 0) return { kind: 'SKIPPED_IN_FLIGHT' };

      const maxRows = (await manager.query(
        `SELECT COALESCE(MAX(attempt_no), 0)::int AS max_no
         FROM delivery_attempts
         WHERE notification_id = $1`,
        [notificationId],
      )) as Array<{ max_no: number }>;
      const attemptNo = maxRows[0].max_no + 1;

      // Retry cap (NEB-75): the next attempt would exceed the allowed number
      // of SEND attempts. Record a FAILED marker attempt (audit trail, no
      // adapter call) and terminate the notification as permanent failure.
      const retryLimit = notificationRetryLimit(this.config);
      if (attemptNo > retryLimit) {
        await manager.query(
          `INSERT INTO delivery_attempts
             (notification_id, attempt_no, channel, status, error_code, error_detail)
           VALUES ($1, $2, $3, 'FAILED', 'RETRY_LIMIT_EXCEEDED', $4)`,
          [
            notificationId,
            attemptNo,
            notification.channel,
            JSON.stringify({
              error: 'RETRY_LIMIT_EXCEEDED',
              detail: `attempt ${attemptNo} exceeds retry limit ${retryLimit}`,
            }),
          ],
        );
        await this.updateNotificationStatus(manager, notification.id, 'FAILED');
        return { kind: 'RETRY_LIMIT_EXCEEDED', attemptNo };
      }

      let retrySha256: ReadonlySet<string> | null = null;
      if (attemptNo > 1 && notification.channel === 'PUSH') {
        retrySha256 = await this.transientFailedSha256(
          notification.id,
          manager,
        );
        if (retrySha256.size === 0) {
          // Nothing retryable: resolve from history WITHOUT a noisy attempt.
          const status = (await this.hasSentDeviceResult(
            notification.id,
            manager,
          ))
            ? 'SENT'
            : 'FAILED';
          await this.updateNotificationStatus(manager, notification.id, status);
          return { kind: 'RESOLVED_WITHOUT_SEND', status };
        }
      }

      const inserted = (await manager.query(
        `INSERT INTO delivery_attempts (notification_id, attempt_no, channel, status)
         VALUES ($1, $2, $3, 'PENDING')
         RETURNING id`,
        [notificationId, attemptNo, notification.channel],
      )) as Array<{ id: string }>;
      return {
        kind: 'CLAIMED',
        notification,
        attemptNo,
        attemptId: inserted[0].id,
        retrySha256,
      };
    });
  }

  /** Adapter lookup + target resolution + the actual (out-of-tx) send. */
  private async executeSend(
    claim: Extract<Claim, { kind: 'CLAIMED' }>,
  ): Promise<SendOutcome> {
    const notification = claim.notification;
    const adapter = this.registry.get(notification.channel);
    if (!adapter) {
      // Defensive: a channel without a deployed adapter (e.g. SMS if it ever
      // ships) fails permanently for THIS notification only; other channels
      // keep working and bootstrap is unaffected.
      return {
        kind: 'AGGREGATE',
        errorCode: 'CHANNEL_ADAPTER_NOT_REGISTERED',
      };
    }

    let targets: ChannelTarget[];
    try {
      targets = await this.resolveTargets(claim);
    } catch (error) {
      if (error instanceof DeviceTokenEncryptionError) {
        return {
          kind: 'AGGREGATE',
          errorCode:
            error.errorCode === 'DEVICE_TOKEN_DECRYPTION_FAILED'
              ? 'TOKEN_DECRYPTION_FAILED'
              : 'TOKEN_DECRYPTION_NOT_CONFIGURED',
        };
      }
      throw error;
    }

    return {
      kind: 'RESULT',
      result: await adapter.send({
        notificationId: notification.id,
        userId: notification.user_id,
        notificationType: notification.type,
        content: notification.content,
        title: notification.title ?? null,
        traceId: notification.trace_id,
        targets,
      }),
    };
  }

  /**
   * PUSH targets: first attempt -> every current device of the user; retry ->
   * only devices whose latest result failed transiently (intersection with
   * existing token rows happens inside listForSend). Other channels resolve
   * their own recipients inside their adapter (NEB-75).
   */
  private async resolveTargets(
    claim: Extract<Claim, { kind: 'CLAIMED' }>,
  ): Promise<ChannelTarget[]> {
    const notification = claim.notification;
    if (notification.channel !== 'PUSH' || !notification.user_id) return [];
    const tokens = await this.deviceTokens.listForSend(
      notification.user_id,
      claim.retrySha256 ?? undefined,
    );
    return tokens.map((token) => ({
      id: token.id,
      correlationKey: token.tokenSha256,
      value: token.token,
    }));
  }

  /** tx2: per-device rows, attempt aggregate, notification status. */
  private async finalize(
    claim: Extract<Claim, { kind: 'CLAIMED' }>,
    outcome: SendOutcome,
  ): Promise<DispatchOutcome> {
    const deviceResults =
      outcome.kind === 'RESULT' ? outcome.result.deviceResults : [];
    const counts = countDeviceResults(deviceResults);
    const aggregate =
      outcome.kind === 'AGGREGATE'
        ? { errorCode: outcome.errorCode, detail: outcome.detail }
        : deviceResults.length === 0
          ? {
              errorCode: outcome.result.errorCode ?? 'ADAPTER_ERROR',
              detail: undefined,
            }
          : null;

    return this.db.transaction(async (manager) => {
      // Serialize finalization against any other writer of this notification.
      await manager.query(
        `SELECT id FROM notifications WHERE id = $1 FOR UPDATE`,
        [claim.notification.id],
      );

      if (deviceResults.length > 0) {
        const values: unknown[] = [];
        const placeholders = deviceResults
          .map((deviceResult, index) => {
            const base = index * 6;
            values.push(
              claim.attemptId,
              claim.notification.id,
              deviceResult.targetId,
              deviceResult.correlationKey,
              deviceResult.status,
              deviceResult.errorCode,
            );
            return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6})`;
          })
          .join(', ');
        await manager.query(
          `INSERT INTO delivery_attempt_devices
             (attempt_id, notification_id, device_token_id, token_sha256, status, error_code)
           VALUES ${placeholders}`,
          values,
        );
      }

      let attemptStatus: AttemptStatus;
      let errorCode: string | null;
      let errorDetail: string;
      let notificationStatus: 'SENT' | 'PENDING' | 'FAILED';
      let classification: AttemptClassification;

      if (aggregate) {
        // Failure before any per-target send. Every aggregate code is
        // permanent EXCEPT unknown ones (ADAPTER_ERROR: transient policy).
        attemptStatus = 'FAILED';
        errorCode = aggregate.errorCode;
        const detail: Record<string, unknown> = { error: aggregate.errorCode };
        if (aggregate.detail) detail.detail = aggregate.detail;
        errorDetail = JSON.stringify(detail);
        notificationStatus =
          classifyDeliveryErrorCode(aggregate.errorCode) === 'transient'
            ? 'PENDING'
            : (await this.hasSentDeviceResult(claim.notification.id, manager))
              ? 'SENT'
              : 'FAILED';
        classification =
          notificationStatus === 'PENDING'
            ? 'transient'
            : notificationStatus === 'FAILED'
              ? 'permanent'
              : null;
      } else {
        attemptStatus = attemptStatusFor(counts);
        errorCode = firstErrorCode(deviceResults);
        errorDetail = attemptDetailSummary(
          counts,
          deviceResults.map((deviceResult) => deviceResult.errorCode),
        );
        notificationStatus = notificationStatusFor(counts);
        classification = classificationFor(counts);
      }

      await manager.query(
        `UPDATE delivery_attempts
         SET status = $1, error_code = $2, error_detail = $3
         WHERE id = $4`,
        [attemptStatus, errorCode, errorDetail, claim.attemptId],
      );
      await this.updateNotificationStatus(
        manager,
        claim.notification.id,
        notificationStatus,
      );

      return {
        status:
          notificationStatus === 'SENT'
            ? ('SENT' as const)
            : notificationStatus === 'PENDING'
              ? ('PENDING_RETRY' as const)
              : ('FAILED' as const),
        attemptNo: claim.attemptNo,
        notificationStatus,
        classification,
        errorCode,
      };
    });
  }

  /** SENT sets sent_at once; PENDING leaves the row for the next retry. */
  private async updateNotificationStatus(
    manager: EntityManager,
    notificationId: string,
    status: 'SENT' | 'PENDING' | 'FAILED',
  ): Promise<void> {
    // status is passed twice ($1 for the column, $2 for the CASE guard):
    // reusing one parameter in both contexts makes PostgreSQL fail with
    // "inconsistent types deduced for parameter".
    await manager.query(
      `UPDATE notifications
       SET status = $1,
           sent_at = CASE
             WHEN $2 = 'SENT' AND sent_at IS NULL THEN now()
             ELSE sent_at
           END,
           updated_at = now()
       WHERE id = $3`,
      [status, status, notificationId],
    );
  }

  /** sha256 set whose LATEST device result is FAILED-transient. */
  private async transientFailedSha256(
    notificationId: string,
    manager: EntityManager,
  ): Promise<Set<string>> {
    const rows = (await manager.query(
      `SELECT DISTINCT ON (token_sha256) token_sha256, status, error_code
       FROM delivery_attempt_devices
       WHERE notification_id = $1
       ORDER BY token_sha256, created_at DESC, id DESC`,
      [notificationId],
    )) as Array<{
      token_sha256: string;
      status: string;
      error_code: string | null;
    }>;
    const retryable = new Set<string>();
    for (const row of rows) {
      if (
        row.status === 'FAILED' &&
        classifyDeliveryErrorCode(row.error_code) === 'transient'
      ) {
        retryable.add(row.token_sha256.trim());
      }
    }
    return retryable;
  }

  private async hasSentDeviceResult(
    notificationId: string,
    manager: EntityManager,
  ): Promise<boolean> {
    const rows = (await manager.query(
      `SELECT 1 FROM delivery_attempt_devices
       WHERE notification_id = $1 AND status = 'SENT'
       LIMIT 1`,
      [notificationId],
    )) as unknown[];
    return rows.length > 0;
  }
}

/**
 * Scrubs long token-like runs (FCM tokens, sha256 hashes, base64 blobs) from
 * an unexpected error message before it may reach error_detail, and caps the
 * length. Raw messages are never persisted verbatim.
 */
export function maskDeliveryErrorDetail(message: string): string {
  return message
    .replace(/[A-Za-z0-9_\-./:+=]{40,}/g, '[REDACTED]')
    .slice(0, 500);
}
