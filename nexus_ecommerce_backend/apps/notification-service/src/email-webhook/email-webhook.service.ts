import { Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { z } from 'zod';
import { maskEmail } from '../channels/email/email-masking.js';

/**
 * SendGrid Event Webhook processing (NEB-75).
 *
 * Idempotency: every event carries sg_event_id (UNIQUE in
 * email_delivery_events). A replayed event is inserted with ON CONFLICT DO
 * NOTHING; if no row was inserted it is a duplicate and the state machine is
 * NOT re-applied. Delivery correlation is by provider_message_id (SendGrid
 * sg_message_id).
 *
 * State machine (PENDING -> SENT -> DELIVERED / BOUNCED / FAILED): the
 * webhook may only move a delivery FORWARD. DELIVERED and BOUNCED are
 * terminal; a late/duplicate event can never regress them. Transitions run in
 * one transaction with a row lock so concurrent webhooks serialize.
 *
 * Privacy: only whitelisted fields are stored, the recipient email is masked
 * and the provider reason is truncated; raw payloads and raw addresses are
 * never persisted or logged.
 */

/** SendGrid -> internal terminal status. Other events (processed, deferred,
 * open, click, spamreport...) do not move the delivery state. */
const SENDGRID_STATUS_MAP: Readonly<Record<string, 'DELIVERED' | 'BOUNCED'>> = {
  delivered: 'DELIVERED',
  bounce: 'BOUNCED',
  dropped: 'BOUNCED',
};

/** Whitelisted event fields; everything else is dropped before persisting. */
const SendgridEventSchema = z.object({
  event: z.string(),
  sg_event_id: z.string(),
  sg_message_id: z.string().optional(),
  email: z.string().optional(),
  timestamp: z.number().int().optional(),
  reason: z.string().optional(),
  status: z.string().optional(),
});

export type SendgridWebhookEvent = z.infer<typeof SendgridEventSchema>;

export interface WebhookProcessResult {
  received: number;
  stored: number;
  duplicated: number;
  unmatched: number;
  transitioned: number;
}

@Injectable()
export class EmailWebhookService {
  private readonly logger = new Logger(EmailWebhookService.name);

  // DataSource must be a value import: emitDecoratorMetadata needs the
  // runtime class for NestJS constructor injection.
  constructor(private readonly db: DataSource) {}

  /**
   * Validates, de-duplicates and applies a batch of webhook events. Malformed
   * events are ignored (counted, never stored). Infrastructure failures (DB)
   * propagate so the endpoint answers 5xx and SendGrid retries the batch;
   * already-stored sg_event_ids make the retry idempotent.
   */
  async processEvents(
    rawEvents: readonly unknown[],
  ): Promise<WebhookProcessResult> {
    const result: WebhookProcessResult = {
      received: rawEvents.length,
      stored: 0,
      duplicated: 0,
      unmatched: 0,
      transitioned: 0,
    };

    for (const raw of rawEvents) {
      const parsed = SendgridEventSchema.safeParse(raw);
      if (!parsed.success) continue;
      const event = parsed.data;

      const stored = await this.recordEvent(event);
      if (stored === 'duplicate') {
        result.duplicated += 1;
        continue;
      }
      result.stored += 1;
      if (stored === 'unmatched') {
        result.unmatched += 1;
        continue;
      }
      if (stored === 'transitioned') result.transitioned += 1;
    }

    this.logger.debug(
      `Webhook batch: received=${result.received} stored=${result.stored} duplicated=${result.duplicated} unmatched=${result.unmatched} transitioned=${result.transitioned}`,
    );
    return result;
  }

  /**
   * Records one event and (when it maps to a terminal status) advances the
   * delivery. Returns the per-event outcome for the batch counters.
   */
  private async recordEvent(
    event: SendgridWebhookEvent,
  ): Promise<'duplicate' | 'unmatched' | 'stored' | 'transitioned'> {
    return this.db.transaction(async (manager) => {
      const delivery = event.sg_message_id
        ? await this.lockDeliveryByProviderId(event.sg_message_id, manager)
        : null;

      const nextStatus =
        delivery !== null ? (SENDGRID_STATUS_MAP[event.event] ?? null) : null;

      // Insert the (masked, whitelisted) event row first: its UNIQUE
      // sg_event_id is the idempotency gate. A conflict means replay.
      const inserted = (await manager.query(
        `INSERT INTO email_delivery_events
           (email_delivery_id, sg_event_id, event, status_after, occurred_at, payload)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ON CONSTRAINT uq_email_delivery_events_sg_event DO NOTHING
         RETURNING id`,
        [
          delivery?.id ?? null,
          event.sg_event_id,
          event.event,
          nextStatus,
          event.timestamp
            ? new Date(event.timestamp * 1000).toISOString()
            : null,
          JSON.stringify(buildStoredPayload(event)),
        ],
      )) as Array<{ id: string }>;
      if (inserted.length === 0) return 'duplicate';
      if (delivery === null) return 'unmatched';
      if (nextStatus === null) return 'stored';

      const moved = await this.applyTransition(
        delivery.id,
        delivery.notificationId,
        delivery.status,
        nextStatus,
        manager,
      );
      return moved ? 'transitioned' : 'stored';
    });
  }

  private async lockDeliveryByProviderId(
    providerMessageId: string,
    manager: EntityManager,
  ): Promise<{ id: string; notificationId: string; status: string } | null> {
    // SendGrid sg_message_id may carry a ".filterX" suffix; split_part strips
    // it (and is a no-op when there is no dot, so exact ids match too).
    // FOR UPDATE serializes concurrent webhooks for the same delivery.
    const rows = (await manager.query(
      `SELECT id, notification_id AS "notificationId", status
       FROM email_deliveries
       WHERE provider_message_id = split_part($1, '.', 1)
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [providerMessageId],
    )) as Array<{ id: string; notificationId: string; status: string }>;
    return rows[0] ?? null;
  }

  /**
   * Advances delivery + notification status only FORWARD. Terminal states
   * (DELIVERED, BOUNCED) are never regressed; a webhook cannot re-open a
   * settled delivery. Returns true when the delivery status changed.
   */
  private async applyTransition(
    deliveryId: string,
    notificationId: string,
    currentStatus: string,
    nextStatus: 'DELIVERED' | 'BOUNCED',
    manager: EntityManager,
  ): Promise<boolean> {
    if (currentStatus === 'DELIVERED' || currentStatus === 'BOUNCED') {
      return false;
    }
    await manager.query(
      `UPDATE email_deliveries
       SET status = $1, last_event_at = now(), updated_at = now()
       WHERE id = $2 AND status NOT IN ('DELIVERED', 'BOUNCED')`,
      [nextStatus, deliveryId],
    );
    // Mirror the terminal outcome onto the notification, again only forward.
    await manager.query(
      `UPDATE notifications
       SET status = $1, updated_at = now()
       WHERE id = $2 AND status NOT IN ('DELIVERED', 'BOUNCED', 'FAILED')`,
      [nextStatus, notificationId],
    );
    return true;
  }
}

/**
 * Builds the persisted payload: whitelisted fields only, email masked,
 * reason truncated. Never stores the raw provider object.
 */
export function buildStoredPayload(
  event: SendgridWebhookEvent,
): Record<string, unknown> {
  const payload: Record<string, unknown> = { event: event.event };
  if (event.sg_message_id) payload.sg_message_id = event.sg_message_id;
  if (event.email) payload.email_masked = maskEmail(event.email);
  if (event.status) payload.provider_status = event.status;
  if (event.reason) payload.reason = event.reason.slice(0, 300);
  return payload;
}
