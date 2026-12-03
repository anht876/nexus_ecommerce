import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Notification DB entity mappings (NEB-71). Schema DDL is owned by the
 * TypeORM migration in src/database/migrations; entities mirror it exactly
 * (synchronize is always false).
 */

@Unique('uq_notifications_event_user_channel', [
  'sourceEventId',
  'userId',
  'channel',
])
@Entity('notifications')
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  /** Null for system notifications that are not tied to a single user. */
  @Column({ name: 'user_id', type: 'uuid', nullable: true }) userId!:
    string | null;
  @Column({ length: 100 }) type!: string;
  /** EMAIL | PUSH (v1 channels; SMS is not supported, CHECK in migration). */
  @Column({ length: 20 }) channel!: string;
  /** PENDING | SENT | DELIVERED | FAILED | BOUNCED (CHECK in migration). */
  @Column({ length: 20, default: 'PENDING' }) status!: string;
  /** Display title rendered by the rules engine (NEB-73); nullable. */
  @Column({ type: 'varchar', length: 200, nullable: true }) title!:
    string | null;
  /** Rendered notification body. Never store tokens or sensitive data. */
  @Column({ type: 'text' }) content!: string;
  /** eventId of the domain event that produced this notification, if any. */
  @Column({ name: 'source_event_id', type: 'uuid', nullable: true })
  sourceEventId!: string | null;
  @Column({ name: 'trace_id', type: 'varchar', length: 200, nullable: true })
  traceId!: string | null;
  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt!: Date | null;
  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Index('idx_notification_preferences_user', ['userId'])
@Entity('notification_preferences')
@Unique('uq_notification_preferences_user_type_channel', [
  'userId',
  'notificationType',
  'channel',
])
export class NotificationPreferenceEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({ name: 'notification_type', length: 100 }) notificationType!: string;
  @Column({ length: 20 }) channel!: string;
  @Column({ type: 'boolean', default: true }) enabled!: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Index('idx_delivery_attempts_notification', ['notificationId'])
@Entity('delivery_attempts')
@Unique('uq_delivery_attempts_notification_attempt', [
  'notificationId',
  'attemptNo',
])
export class DeliveryAttemptEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'notification_id', type: 'uuid' }) notificationId!: string;
  @Column({ name: 'attempt_no', type: 'integer' }) attemptNo!: number;
  @Column({ length: 20 }) channel!: string;
  @Column({ length: 20 }) status!: string;
  @Column({ name: 'error_code', type: 'varchar', length: 100, nullable: true })
  errorCode!: string | null;
  /** Masked error detail. Never store tokens or sensitive data. */
  @Column({ name: 'error_detail', type: 'text', nullable: true }) errorDetail!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

/**
 * Consumer idempotency table: (message_id, consumer_name) is UNIQUE, where
 * message_id is the event envelope eventId and consumer_name identifies the
 * queue/consumer so one service may run several consumers safely.
 */
@Entity('processed_messages')
@Unique('uq_processed_messages_message_consumer', ['messageId', 'consumerName'])
export class ProcessedMessageEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'message_id', type: 'uuid' }) messageId!: string;
  @Column({ name: 'consumer_name', length: 150 }) consumerName!: string;
  @Column({ name: 'event_type', length: 100 }) eventType!: string;
  @Column({ name: 'trace_id', type: 'varchar', length: 200, nullable: true })
  traceId!: string | null;
  @CreateDateColumn({ name: 'processed_at', type: 'timestamptz' })
  processedAt!: Date;
}

/**
 * Immutable event log (NEB-72): one row per event published or received by
 * this service. UNIQUE (event_id, action) makes redelivery idempotent; there
 * is intentionally no update path and no UpdateDateColumn. `message` stores
 * the full event envelope with sensitive fields masked.
 */
@Index('idx_event_logs_created_at', ['createdAt'])
@Index('idx_event_logs_event_type', ['eventType'])
@Index('idx_event_logs_trace_id', ['traceId'])
@Entity('event_logs')
@Unique('uq_event_logs_event_action', ['eventId', 'action'])
export class EventLogEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  /** PUBLISH | RECEIVE (CHECK in migration). */
  @Column({ length: 20 }) action!: string;
  @Column({ name: 'event_type', length: 100 }) eventType!: string;
  @Column({ name: 'event_id', type: 'uuid' }) eventId!: string;
  @Column({ name: 'trace_id', type: 'varchar', length: 200, nullable: true })
  traceId!: string | null;
  /** Always this service; the event source is envelope.producer in message. */
  @Column({ length: 150 }) operator!: string;
  /** Masked event envelope content. Never store tokens or sensitive data. */
  @Column({ type: 'jsonb' }) message!: Record<string, unknown>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

/**
 * Push device tokens (NEB-76). The raw FCM registration token is stored
 * ENCRYPTED (AES-256-GCM, key from DEVICE_TOKEN_ENCRYPTION_KEY) and is only
 * decrypted in memory right before a send. token_sha256 is the global lookup
 * key: UNIQUE across all users, so re-registering the same device under
 * another user transfers ownership instead of duplicating the row.
 */
@Index('idx_device_tokens_user', ['userId'])
@Entity('device_tokens')
@Unique('uq_device_tokens_sha256', ['tokenSha256'])
export class DeviceTokenEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({ name: 'token_sha256', type: 'char', length: 64 })
  tokenSha256!: string;
  /** AES-256-GCM ciphertext (base64). Never the plaintext token. */
  @Column({ name: 'token_encrypted', type: 'text' }) tokenEncrypted!: string;
  /** ANDROID | IOS | WEB (CHECK in migration). */
  @Column({ length: 20 }) platform!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/**
 * Per-device outcome of one delivery attempt (NEB-76). Enables NEB-77 to
 * retry only the devices that failed transiently without re-sending to
 * devices that already received the notification. device_token_id is nullable
 * because confirmed-dead tokens are auto-deleted after the send; token_sha256
 * is the stable correlation key (raw tokens are never stored here).
 */
@Index('idx_delivery_attempt_devices_notification', ['notificationId'])
@Index('idx_delivery_attempt_devices_attempt', ['attemptId'])
@Entity('delivery_attempt_devices')
export class DeliveryAttemptDeviceEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'attempt_id', type: 'uuid' }) attemptId!: string;
  @Column({ name: 'notification_id', type: 'uuid' }) notificationId!: string;
  @Column({ name: 'device_token_id', type: 'uuid', nullable: true })
  deviceTokenId!: string | null;
  @Column({ name: 'token_sha256', type: 'char', length: 64 })
  tokenSha256!: string;
  /** SENT | FAILED (CHECK in migration). */
  @Column({ length: 10 }) status!: string;
  @Column({ name: 'error_code', type: 'varchar', length: 100, nullable: true })
  errorCode!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

/**
 * Contact book of the notification service (NEB-75): user_id -> email,
 * seeded from the UserRegistered event. The email adapter resolves the
 * recipient through this table. KNOWN LIMITATION: UserUpdated is still a
 * stub, so email changes in identity-service do not propagate yet and the
 * stored address can be stale (accepted for NEB-75).
 */
@Entity('user_contacts')
@Unique('uq_user_contacts_user', ['userId'])
export class UserContactEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  /** Recipient address (PII): masked in logs and in email_deliveries. */
  @Column({ length: 320 }) email!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/**
 * Versioned Handlebars email template (NEB-75). template_key is the
 * notification type; GENERIC (seeded) is the fallback. required_vars lists
 * variables that must be present and non-empty at render time.
 */
@Entity('email_templates')
@Unique('uq_email_templates_key_version_locale', [
  'templateKey',
  'version',
  'locale',
])
export class EmailTemplateEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'template_key', length: 100 }) templateKey!: string;
  @Column({ type: 'integer' }) version!: number;
  @Column({ length: 10 }) locale!: string;
  @Column({ type: 'text' }) subject!: string;
  @Column({ type: 'text' }) body!: string;
  @Column({ name: 'required_vars', type: 'jsonb', default: '[]' })
  requiredVars!: string[];
  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/**
 * One send of one notification over the email channel (NEB-75); a retry
 * creates a new row. provider_message_id (SendGrid X-Message-Id, UNIQUE when
 * known) correlates signed webhook events. Status machine:
 * PENDING -> SENT -> DELIVERED / BOUNCED / FAILED; DELIVERED/BOUNCED are set
 * only by the webhook, never by the send path. recipient_email_masked never
 * holds the raw address.
 */
@Index('idx_email_deliveries_notification', ['notificationId'])
@Entity('email_deliveries')
@Unique('uq_email_deliveries_provider_message', ['providerMessageId'])
export class EmailDeliveryEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'notification_id', type: 'uuid' }) notificationId!: string;
  @Column({
    name: 'provider_message_id',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  providerMessageId!: string | null;
  @Column({ name: 'recipient_email_masked', length: 200 })
  recipientEmailMasked!: string;
  @Column({
    name: 'template_key',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  templateKey!: string | null;
  @Column({ name: 'template_version', type: 'integer', nullable: true })
  templateVersion!: number | null;
  @Column({ type: 'varchar', length: 10, nullable: true })
  locale!: string | null;
  /** PENDING | SENT | DELIVERED | BOUNCED | FAILED (CHECK in migration). */
  @Column({ length: 20, default: 'PENDING' }) status!: string;
  @Column({ name: 'error_code', type: 'varchar', length: 100, nullable: true })
  errorCode!: string | null;
  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt!: Date | null;
  @Column({ name: 'last_event_at', type: 'timestamptz', nullable: true })
  lastEventAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/**
 * Filtered + masked SendGrid webhook event log (NEB-75). UNIQUE sg_event_id
 * makes webhook processing idempotent across provider retries; replayed
 * events are counted as duplicates and never re-applied. email_delivery_id
 * is null for events that could not be correlated to a delivery.
 */
@Index('idx_email_delivery_events_delivery', ['emailDeliveryId'])
@Entity('email_delivery_events')
@Unique('uq_email_delivery_events_sg_event', ['sgEventId'])
export class EmailDeliveryEventEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'email_delivery_id', type: 'uuid', nullable: true })
  emailDeliveryId!: string | null;
  @Column({ name: 'sg_event_id', type: 'varchar', length: 200 })
  sgEventId!: string;
  @Column({ length: 50 }) event!: string;
  /** Terminal status this event maps to; null for non-status events. The
   * forward-only guard decides whether it was actually applied. */
  @Column({ name: 'status_after', type: 'varchar', length: 20, nullable: true })
  statusAfter!: string | null;
  @Column({ name: 'occurred_at', type: 'timestamptz', nullable: true })
  occurredAt!: Date | null;
  /** Whitelisted fields only, email masked, reason truncated. */
  @Column({ type: 'jsonb' }) payload!: Record<string, unknown>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

/**
 * Outbox row (NEB-77): one event of this service, written in the same
 * transaction as the state change that caused it and published by the relay
 * once RabbitMQ is available. UNIQUE (event_id) makes the enqueue idempotent.
 * `lastError` holds a SHORT reason code, never a raw driver message.
 * The partial index on PENDING rows lives in the migration only (TypeORM
 * cannot express a WHERE clause on @Index portably).
 */
@Index('idx_notification_outbox_event_type', ['eventType'])
@Entity('notification_outbox')
export class NotificationOutboxEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'event_id', type: 'uuid', unique: true }) eventId!: string;
  @Column({ name: 'event_type', length: 100 }) eventType!: string;
  @Column({ name: 'event_version', type: 'integer' }) eventVersion!: number;
  /** Routing-key domain resolved from the event definition, not the producer. */
  @Column({ length: 50 }) domain!: string;
  @Column({ type: 'jsonb' }) envelope!: Record<string, unknown>;
  @Column({ length: 20, default: 'PENDING' }) status!: string;
  @Column({ type: 'integer', default: 0 }) attempts!: number;
  @Column({ name: 'last_error', type: 'varchar', length: 64, nullable: true })
  lastError!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;
}

/**
 * Persisted broker-health state (NEB-77), one row per broker.
 *
 * Durability is the point: a restart during an outage must neither emit a
 * second MessageBrokerUnavailable for the same outage nor miss the matching
 * MessageBrokerRecovered. The two event ids are generated once per outage and
 * reused as the envelope eventIds, so re-enqueueing after a restart collides
 * with uq_notification_outbox_event instead of duplicating the event.
 */
@Entity('broker_health_state')
export class BrokerHealthStateEntity {
  @Column({ name: 'broker_id', length: 100, primary: true }) brokerId!: string;
  @Column({ name: 'service_id', length: 100 }) serviceId!: string;
  @Column({ length: 20, default: 'AVAILABLE' }) state!: string;
  @Column({ name: 'outage_id', type: 'uuid', nullable: true })
  outageId!: string | null;
  @Column({ name: 'unavailable_event_id', type: 'uuid', nullable: true })
  unavailableEventId!: string | null;
  @Column({ name: 'recovered_event_id', type: 'uuid', nullable: true })
  recoveredEventId!: string | null;
  @Column({ name: 'detected_at', type: 'timestamptz', nullable: true })
  detectedAt!: Date | null;
  @Column({ name: 'consecutive_failures', type: 'integer', default: 0 })
  consecutiveFailures!: number;
  @Column({ name: 'last_reason', type: 'varchar', length: 64, nullable: true })
  lastReason!: string | null;
  @Column({ name: 'last_check_at', type: 'timestamptz', nullable: true })
  lastCheckAt!: Date | null;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

export const NOTIFICATION_ENTITIES = [
  NotificationEntity,
  NotificationPreferenceEntity,
  DeliveryAttemptEntity,
  ProcessedMessageEntity,
  EventLogEntity,
  DeviceTokenEntity,
  DeliveryAttemptDeviceEntity,
  UserContactEntity,
  EmailTemplateEntity,
  EmailDeliveryEntity,
  EmailDeliveryEventEntity,
  NotificationOutboxEntity,
  BrokerHealthStateEntity,
];
