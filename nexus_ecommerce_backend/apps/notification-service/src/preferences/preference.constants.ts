/**
 * NEB-74 notification preference contract.
 *
 * The notification type keys below are a STABLE CONTRACT shared with NEB-73
 * (event-to-notification rules) and NEB-76 (channel routing): NEB-73 must use
 * these exact keys when creating notifications, and EVENT_TO_NOTIFICATION_TYPE
 * is the agreed event -> type mapping. Do not rename keys without a migration
 * and an approved contract change.
 *
 * Only events that are already bound to the notification-service.events queue
 * in the @nexus/rabbitmq topology (NEB-14) appear in the mapping. Log-only
 * events (OrderCompleted, AuctionStarted, AuctionScheduled, AuctionSettled,
 * Cart*, ...) are intentionally excluded; changing that requires a topology
 * decision first.
 *
 * SYSTEM-domain events (SystemHealthCheckFailed/Recovered,
 * MessageBrokerUnavailable/Recovered, SystemConfigUpdated) are operational
 * alerts, not per-user notifications: they have NO preference key and are
 * never user-toggleable. NEEDS CONFIRMATION: how/whether they reach users is
 * decided by NEB-73/NEB-77.
 */

/** MVP channels. SMS is disabled (SRS: SMS_NOTIFICATION_ENABLED=false). */
export const NOTIFICATION_CHANNELS = ['EMAIL', 'PUSH'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** Stable notification type keys (notification_preferences.notification_type). */
export const NOTIFICATION_TYPES = [
  'ORDER',
  'PAYMENT',
  'AUCTION_WON',
  'AUCTION_PAYMENT_TIMEOUT',
  'AUCTION_ACTIVITY',
  'SHIPPING',
  'ACCOUNT',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * Transactional (mandatory) types: always delivered even if the user disabled
 * them, while TRANSACTIONAL_NOTIFICATION_MANDATORY=true. Per SRS v1.0 only
 * order and payment notifications qualify.
 *
 * AUCTION_WON (AuctionWon) and AUCTION_PAYMENT_TIMEOUT (AuctionPaymentTimeout)
 * are separate keys but NOT mandatory: the ticket only says "consider" them,
 * and the user confirmed they stay optional. Keeping them as dedicated keys
 * means flipping them to mandatory later is a one-line change here — no key
 * rename, no migration, no break for NEB-73.
 */
export const MANDATORY_NOTIFICATION_TYPES: readonly NotificationType[] = [
  'ORDER',
  'PAYMENT',
];

/**
 * Agreed event -> notification type mapping (contract with NEB-73). Every
 * event listed here is bound to notification-service.events in the topology.
 * UserRegistered is absent on purpose: it seeds default preferences, it does
 * not produce a notification.
 */
export const EVENT_TO_NOTIFICATION_TYPE: Readonly<
  Record<string, NotificationType>
> = {
  // ORDER (mandatory)
  OrderCreated: 'ORDER',
  OrderCancelled: 'ORDER',
  OrderRefundRequested: 'ORDER',
  OrderRefundCompleted: 'ORDER',
  // PAYMENT (mandatory)
  OrderPaid: 'PAYMENT',
  OrderPaymentFailed: 'PAYMENT',
  // Auction settlement: dedicated keys, optional (see note above)
  AuctionWon: 'AUCTION_WON',
  AuctionPaymentTimeout: 'AUCTION_PAYMENT_TIMEOUT',
  // Auction activity: optional
  Outbid: 'AUCTION_ACTIVITY',
  AuctionCancelled: 'AUCTION_ACTIVITY',
  AuctionFailed: 'AUCTION_ACTIVITY',
  // Shipment lifecycle: optional (full event names, no wildcards)
  ShipmentCreated: 'SHIPPING',
  ShipmentPickedUp: 'SHIPPING',
  ShipmentInTransit: 'SHIPPING',
  ShipmentDelivered: 'SHIPPING',
  ShipmentFailed: 'SHIPPING',
  ShipmentReturned: 'SHIPPING',
  // Account / IAM / reputation: optional
  UserPasswordReset: 'ACCOUNT',
  UserPasswordChanged: 'ACCOUNT',
  TrustLevelChanged: 'ACCOUNT',
  ReputationPenaltyApplied: 'ACCOUNT',
};

/** Env flag names (SRS defaults: all true). */
export const ENV_TRANSACTIONAL_NOTIFICATION_MANDATORY =
  'TRANSACTIONAL_NOTIFICATION_MANDATORY';
export const ENV_CHANNEL_ENABLED: Readonly<
  Record<NotificationChannel, string>
> = {
  EMAIL: 'EMAIL_NOTIFICATION_ENABLED',
  PUSH: 'PUSH_NOTIFICATION_ENABLED',
};

/**
 * An env flag counts as enabled unless it is explicitly "false" (SRS default
 * for TRANSACTIONAL_NOTIFICATION_MANDATORY, EMAIL_NOTIFICATION_ENABLED and
 * PUSH_NOTIFICATION_ENABLED is true).
 */
export function envFlagEnabled(value: string | undefined): boolean {
  return value !== 'false';
}

export function isMandatoryType(type: NotificationType): boolean {
  return MANDATORY_NOTIFICATION_TYPES.includes(type);
}
