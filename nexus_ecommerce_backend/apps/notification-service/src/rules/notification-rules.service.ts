import { Injectable, Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { EventEnvelope } from '@nexus/event-bus';
import { NotificationPermanentError } from '../consumer/error-classifier.js';
import type { NotificationChannel } from '../preferences/preference.constants.js';
import { ChannelRoutingService } from '../channels/routing.service.js';
import {
  renderNotificationTemplate,
  renderNotificationTitle,
} from './content-template.js';
import type { NotificationRule } from './notification-rules.js';

/**
 * Rules engine (NEB-73): turns one validated event envelope into notification
 * rows — one per (recipient x channel) — inside the caller's transaction.
 *
 * Contract:
 * - runs inside the consumer's claim transaction (the same one that inserts
 *   the processed_messages row), so event handling and notification creation
 *   commit or roll back atomically;
 * - recipients come only from fields guaranteed by the event's REAL v1 schema
 *   (defensive re-parse: a contract-impossible payload is a permanent error
 *   and goes to the DLQ instead of retrying forever);
 * - channels are decided per recipient by ChannelRoutingService (preferences,
 *   mandatory transactional types, global switches) — never by the rule;
 * - deduplication: INSERT ... ON CONFLICT (source_event_id, user_id, channel)
 *   DO NOTHING, backed by uq_notifications_event_user_channel. Together with
 *   the transactional processed_messages claim this makes creation idempotent
 *   per eventId + recipient + channel even under concurrent consumers;
 * - this service performs NO dispatch: sending is post-commit work (see
 *   NotificationRuleHandler), so no network I/O happens inside the transaction
 *   and no dispatch can observe uncommitted rows.
 */

export interface CreatedNotification {
  readonly id: string;
  readonly userId: string;
  readonly channel: NotificationChannel;
}

export interface RuleApplyResult {
  readonly created: readonly CreatedNotification[];
  /** Rows skipped by the dedup constraint (same event+recipient+channel). */
  readonly duplicates: number;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class NotificationRulesService {
  private readonly logger = new Logger(NotificationRulesService.name);

  constructor(private readonly routing: ChannelRoutingService) {}

  async apply(
    rule: NotificationRule,
    envelope: EventEnvelope,
    manager: EntityManager,
  ): Promise<RuleApplyResult> {
    if (
      rule.status !== 'ACTIVE' ||
      !rule.payloadSchema ||
      !rule.recipients ||
      rule.recipients.length === 0
    ) {
      // Defense in depth: only ACTIVE rules get a handler, so reaching this
      // branch is a wiring bug. Permanent: retrying cannot activate the rule.
      throw new NotificationPermanentError(
        `Notification rule for "${rule.eventType}" is not active (NEEDS CONFIRMATION); refusing to create notifications from an unapproved payload contract.`,
      );
    }

    const parsed = rule.payloadSchema.safeParse(envelope.payload);
    if (!parsed.success) {
      throw new NotificationPermanentError(
        `${rule.eventType} payload failed contract validation for eventId=${envelope.eventId}`,
      );
    }
    const payload = parsed.data as Record<string, unknown>;

    const created: CreatedNotification[] = [];
    let duplicates = 0;
    for (const recipient of rule.recipients) {
      const userId = payload[recipient.field];
      if (typeof userId !== 'string' || !UUID_PATTERN.test(userId)) {
        // The real schema already guarantees the field; this is the belt to
        // its suspenders (e.g. a future schema edit). Permanent: a redelivery
        // carries the same payload. No payload values are included in the log.
        throw new NotificationPermanentError(
          `${rule.eventType} payload is missing a valid recipient field "${recipient.field}" for eventId=${envelope.eventId}`,
        );
      }

      const channels = await this.routing.routeForType(
        { userId, type: rule.notificationType },
        manager,
      );
      if (channels.length === 0) {
        this.logger.debug(
          `No channels routed: eventType=${rule.eventType} eventId=${envelope.eventId} role=${recipient.role}`,
        );
        continue;
      }

      const title = renderNotificationTitle(recipient.titleTemplate, payload);
      const content = renderNotificationTemplate(
        recipient.contentTemplate,
        payload,
      );
      for (const channel of channels) {
        const rows = (await manager.query(
          `INSERT INTO notifications
             (user_id, type, channel, status, title, content, source_event_id, trace_id)
           VALUES ($1, $2, $3, 'PENDING', $4, $5, $6, $7)
           ON CONFLICT (source_event_id, user_id, channel) DO NOTHING
           RETURNING id`,
          [
            userId,
            rule.notificationType,
            channel,
            title,
            content,
            envelope.eventId,
            envelope.traceId ?? null,
          ],
        )) as Array<{ id: string }>;
        if (rows.length > 0) {
          created.push({ id: rows[0].id, userId, channel });
        } else {
          duplicates += 1;
        }
      }
    }

    this.logger.log(
      `Rule applied: eventType=${rule.eventType} eventId=${envelope.eventId} type=${rule.notificationType} created=${created.length} deduplicated=${duplicates}`,
    );
    return { created, duplicates };
  }
}
