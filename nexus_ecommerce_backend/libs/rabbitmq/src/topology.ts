import {
  buildRoutingKey,
  defaultEventRegistry,
  domainForProducer,
} from '@nexus/event-bus';
import { delayLabel, RETRY_PROFILES, type RetryProfile } from './constants.js';

const rk = buildRoutingKey;

export interface DomainEvents {
  readonly domain: string;
  readonly events: readonly string[];
}

/**
 * All 64 events of the SRS Event Message Table grouped by routing-key domain.
 * Derived from the @nexus/event-bus registry (NEB-13) at module load: the
 * registry is the single source of truth for event names, so this list can
 * never drift from it. Deduplicated by eventType across versions.
 */
export const ALL_EVENTS: readonly DomainEvents[] = (() => {
  const byDomain = new Map<string, string[]>();
  for (const definition of defaultEventRegistry.listRegisteredEvents()) {
    const domain = domainForProducer(definition.producer);
    const events = byDomain.get(domain);
    if (!events) {
      byDomain.set(domain, [definition.eventType]);
    } else if (!events.includes(definition.eventType)) {
      events.push(definition.eventType);
    }
  }
  return [...byDomain.entries()].map(([domain, events]) => ({
    domain,
    events,
  }));
})();

/**
 * Binding groups below use SRS names only. Renames from the legacy non-SRS
 * names of the first draft:
 * - "OrderRefunded"            -> OrderRefundRequested + OrderRefundCompleted
 * - "ShipmentStatusUpdated"    -> ShipmentPickedUp / ShipmentInTransit /
 *                                 ShipmentFailed / ShipmentReturned
 * - "InventoryUpdated"         -> InventoryAdjusted
 * - "InventoryStatusChanged"   -> dropped (no SRS equivalent)
 * - "CartUpdated"              -> CartItemUpdated (log-only)
 * - "CategoryStatusChanged"    -> dropped (no SRS equivalent)
 */

/** Catalog product events (SRS names). */
export const PRODUCT_EVENTS = [
  'ProductCreated',
  'ProductUpdated',
  'ProductDeleted',
  'ProductStatusChanged',
] as const;

/** Commerce order events consumed by notification-service. */
export const ORDER_EVENTS = [
  'OrderCreated',
  'OrderPaid',
  'OrderPaymentFailed',
  'OrderCancelled',
  'OrderRefundRequested',
  'OrderRefundCompleted',
] as const;

/** Fulfillment inventory events consumed by commerce-service. */
export const INVENTORY_EVENTS = [
  'InventoryReserved',
  'InventoryReleased',
  'InventoryAdjusted',
] as const;

/** Fulfillment shipment lifecycle events consumed by notification + commerce. */
export const SHIPMENT_EVENTS = [
  'ShipmentCreated',
  'ShipmentPickedUp',
  'ShipmentInTransit',
  'ShipmentDelivered',
  'ShipmentFailed',
  'ShipmentReturned',
] as const;

/** System-domain events, including Identity-owned reputation policy updates. */
export const SYSTEM_EVENTS = [
  'SystemHealthCheckFailed',
  'SystemHealthCheckRecovered',
  'MessageBrokerUnavailable',
  'MessageBrokerRecovered',
  'SystemConfigUpdated',
] as const;

/**
 * Events that are intentionally log-only: no specific consumer queue binds to
 * them, so only the event-log catch-all (`#`) receives them. Kept explicit so
 * the coverage test can assert every other event has a dedicated consumer.
 *
 * NEEDS CONFIRMATION: the SRS Event Message Table defines no producer/consumer
 * matrix, so the events below have no dedicated consumer yet (they never had a
 * binding, or their legacy binding name does not exist in the SRS):
 * CartItemUpdated, CartExpired, AuctionScheduled, AuctionSettled,
 * InventoryChecked, InventoryCommitted, InventoryReservationExpired.
 */
export const LOG_ONLY_EVENTS: readonly string[] = [
  // user/IAM: audit-only events
  'UserLoggedIn',
  'UserLoggedOut',
  'UserRoleAssigned',
  // catalog: category events
  'CategoryCreated',
  'CategoryUpdated',
  'CategoryDeleted',
  // commerce: cart lifecycle and checkout
  'CartCreated',
  'CartItemAdded',
  'CartItemUpdated',
  'CartItemRemoved',
  'CartExpired',
  'CheckoutStarted',
  // auction: lifecycle events (consumers read state via projections instead)
  'AuctionCreated',
  'AuctionScheduled',
  'AuctionStarted',
  'AuctionEnded',
  'AuctionSettled',
  'BidPlaced',
  // fulfillment
  'ShippingQuoteRequested',
  'InventoryChecked',
  'InventoryCommitted',
  'InventoryReservationExpired',
  // notification: emitted by notification-service itself
  'NotificationCreated',
  'NotificationSent',
  'NotificationFailed',
];

/** Naming helpers for the per-queue retry/DLQ topology. */
export function retryExchange(queue: string): string {
  return `${queue}.retry`;
}
export function retryQueue(queue: string, delayMs: number): string {
  return `${queue}.retry.${delayLabel(delayMs)}`;
}
export function dlxExchange(queue: string): string {
  return `${queue}.dlx`;
}
export function dlqQueue(queue: string): string {
  return `${queue}.dlq`;
}

export interface ConsumerTopology {
  /** Consumer service name, e.g. `notification-service`. */
  readonly service: string;
  /** Main queue name. */
  readonly queue: string;
  /** Explicit routing keys this queue binds to on the topic exchange. */
  readonly routingKeys: readonly string[];
  readonly retryProfile: RetryProfile;
  readonly note?: string;
}

const DEFAULT = RETRY_PROFILES.default;

/**
 * Declarative consumer topology: the single source of truth for queue/binding
 * setup. Binding keys are explicit (no AMQP wildcards) except the catch-all
 * event-log queue. NEEDS CONFIRMATION: reporting-service has no binding yet.
 */
export const CONSUMER_TOPOLOGY: readonly ConsumerTopology[] = [
  {
    service: 'notification-service',
    queue: 'notification-service.events',
    routingKeys: [
      rk('user', 'UserRegistered'),
      rk('user', 'UserPasswordReset'),
      rk('user', 'UserPasswordChanged'),
      rk('user', 'ReputationPenaltyApplied'),
      rk('user', 'TrustLevelChanged'),
      rk('auction', 'Outbid'),
      rk('auction', 'AuctionWon'),
      rk('auction', 'AuctionFailed'),
      rk('auction', 'AuctionCancelled'),
      rk('auction', 'AuctionPaymentTimeout'),
      ...ORDER_EVENTS.map((e) => rk('commerce', e)),
      ...SHIPMENT_EVENTS.map((e) => rk('fulfillment', e)),
      ...SYSTEM_EVENTS.map((e) => rk('system', e)),
    ],
    retryProfile: DEFAULT,
  },
  {
    service: 'notification-service',
    queue: 'notification-service.event-log',
    // Catch-all queue for the event log (NEB-72).
    routingKeys: ['#'],
    retryProfile: DEFAULT,
    note: 'NEB-72: nhan tat ca event.',
  },
  {
    service: 'commerce-service',
    queue: 'commerce-service.events',
    routingKeys: [
      rk('auction', 'AuctionWon'),
      rk('auction', 'AuctionPaymentTimeout'),
      rk('auction', 'AuctionCancelled'),
      ...INVENTORY_EVENTS.map((e) => rk('fulfillment', e)),
      ...SHIPMENT_EVENTS.map((e) => rk('fulfillment', e)),
      ...PRODUCT_EVENTS.map((e) => rk('catalog', e)),
      rk('user', 'UserDeleted'),
    ],
    retryProfile: DEFAULT,
  },
  {
    service: 'auction-service',
    queue: 'auction-service.events',
    routingKeys: [
      rk('commerce', 'OrderCreated'),
      rk('commerce', 'OrderPaid'),
      rk('commerce', 'OrderPaymentFailed'),
      rk('commerce', 'OrderCancelled'),
      rk('catalog', 'ProductUpdated'),
      rk('catalog', 'ProductDeleted'),
      rk('catalog', 'ProductStatusChanged'),
    ],
    retryProfile: DEFAULT,
  },
  {
    service: 'auction-service',
    queue: 'auction-service.eligibility',
    routingKeys: [
      rk('user', 'ReputationScoreUpdated'),
      rk('user', 'TrustLevelChanged'),
      rk('user', 'ReputationPenaltyApplied'),
      rk('user', 'UserUpdated'),
      rk('user', 'UserDeleted'),
      rk('system', 'SystemConfigUpdated'),
    ],
    retryProfile: DEFAULT,
    note: 'Eligibility projection consumer for Identity account and reputation events.',
  },
  {
    service: 'identity-service',
    queue: 'identity-service.events',
    routingKeys: [
      rk('auction', 'AuctionPaymentTimeout'),
      rk('user', 'UserRated'),
    ],
    retryProfile: DEFAULT,
  },
  {
    service: 'identity-service',
    queue: 'identity-service.order-completed',
    routingKeys: [rk('commerce', 'OrderCompleted')],
    retryProfile: DEFAULT,
  },
  {
    service: 'fulfillment-service',
    queue: 'fulfillment-service.events',
    routingKeys: [
      rk('commerce', 'OrderPaid'),
      rk('commerce', 'OrderCancelled'),
      rk('commerce', 'InventoryReleaseRequested'),
      rk('commerce', 'InventoryCommitRequested'),
    ],
    retryProfile: DEFAULT,
  },
  {
    service: 'reporting-service',
    queue: 'reporting-service.events',
    routingKeys: [
      ...ORDER_EVENTS.map((event) => rk('commerce', event)),
      ...PRODUCT_EVENTS.map((event) => rk('catalog', event)),
      ...INVENTORY_EVENTS.map((event) => rk('fulfillment', event)),
      ...SHIPMENT_EVENTS.map((event) => rk('fulfillment', event)),
    ],
    retryProfile: DEFAULT,
  },
];
