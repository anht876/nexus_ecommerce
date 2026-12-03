#!/usr/bin/env node
/**
 * Declares the full Project Nexus RabbitMQ topology idempotently.
 * KEEP IN SYNC with libs/rabbitmq/src/topology.ts (single source of truth).
 * The sync is enforced by libs/rabbitmq/test/setup-topology-sync.spec.ts,
 * which requires this file and compares every list below against the TS
 * topology (events, exchanges, queues, bindings, retry queues).
 */
const path = require('node:path');
const amqp = require('amqplib');

const EXCHANGE_EVENTS = 'nexus.events';
const EXCHANGE_ALTERNATE = 'nexus.events.ae';
const QUEUE_UNROUTED = 'system.unrouted';
const DLQ_ROUTING_KEY = 'dead';

const rk = (domain, eventType) => `${domain}.${eventType}`;

/**
 * All 64 SRS Event Message Table events grouped by routing-key domain.
 * Mirrors ALL_EVENTS derived from the @nexus/event-bus registry in topology.ts.
 */
const ALL_EVENTS = [
  {
    domain: 'user',
    events: [
      'UserRegistered',
      'UserUpdated',
      'UserDeleted',
      'UserPasswordChanged',
      'UserPasswordReset',
      'UserLoggedIn',
      'UserLoggedOut',
      'UserRoleAssigned',
      'UserRated',
      'ReputationScoreUpdated',
      'ReputationPenaltyApplied',
      'TrustLevelChanged',
    ],
  },
  {
    domain: 'catalog',
    events: [
      'ProductCreated',
      'ProductUpdated',
      'ProductDeleted',
      'ProductStatusChanged',
      'CategoryCreated',
      'CategoryUpdated',
      'CategoryDeleted',
    ],
  },
  {
    domain: 'commerce',
    events: [
      'CartCreated',
      'CartItemAdded',
      'CartItemUpdated',
      'CartItemRemoved',
      'CartExpired',
      'CheckoutStarted',
      'OrderCreated',
      'OrderCancelled',
      'OrderPaid',
      'OrderPaymentFailed',
      'OrderCompleted',
      'OrderRefundRequested',
      'OrderRefundCompleted',
    ],
  },
  {
    domain: 'auction',
    events: [
      'AuctionCreated',
      'AuctionScheduled',
      'AuctionStarted',
      'BidPlaced',
      'Outbid',
      'AuctionCancelled',
      'AuctionEnded',
      'AuctionWon',
      'AuctionFailed',
      'AuctionPaymentTimeout',
      'AuctionSettled',
    ],
  },
  {
    domain: 'fulfillment',
    events: [
      'InventoryChecked',
      'InventoryReserved',
      'InventoryReleased',
      'InventoryCommitted',
      'InventoryAdjusted',
      'InventoryReservationExpired',
      'ShippingQuoteRequested',
      'ShipmentCreated',
      'ShipmentPickedUp',
      'ShipmentInTransit',
      'ShipmentDelivered',
      'ShipmentFailed',
      'ShipmentReturned',
    ],
  },
  {
    domain: 'notification',
    events: ['NotificationCreated', 'NotificationSent', 'NotificationFailed'],
  },
  {
    domain: 'system',
    events: [
      'SystemConfigUpdated',
      'SystemHealthCheckFailed',
      'SystemHealthCheckRecovered',
      'MessageBrokerUnavailable',
      'MessageBrokerRecovered',
    ],
  },
];

// Binding groups (SRS names only). Renames from legacy non-SRS names:
// OrderRefunded -> OrderRefundRequested/OrderRefundCompleted;
// ShipmentStatusUpdated -> ShipmentPickedUp/InTransit/Failed/Returned;
// InventoryUpdated -> InventoryAdjusted; InventoryStatusChanged dropped.
const PRODUCT_EVENTS = [
  'ProductCreated',
  'ProductUpdated',
  'ProductDeleted',
  'ProductStatusChanged',
];
const ORDER_EVENTS = [
  'OrderCreated',
  'OrderPaid',
  'OrderPaymentFailed',
  'OrderCancelled',
  'OrderRefundRequested',
  'OrderRefundCompleted',
];
const INVENTORY_EVENTS = [
  'InventoryReserved',
  'InventoryReleased',
  'InventoryAdjusted',
];
const SHIPMENT_EVENTS = [
  'ShipmentCreated',
  'ShipmentPickedUp',
  'ShipmentInTransit',
  'ShipmentDelivered',
  'ShipmentFailed',
  'ShipmentReturned',
];
const SYSTEM_EVENTS = [
  'SystemHealthCheckFailed',
  'SystemHealthCheckRecovered',
  'MessageBrokerUnavailable',
  'MessageBrokerRecovered',
  'SystemConfigUpdated',
];

const delayLabel = (ms) =>
  ms % 60000 === 0
    ? `${ms / 60000}m`
    : ms % 1000 === 0
      ? `${ms / 1000}s`
      : `${ms}ms`;

// Retry/DLQ names derive from the source queue name so that two queues of the
// same service (e.g. events + event-log) never collide on retry/DLQ resources.
const retryExchange = (queue) => `${queue}.retry`;
const retryQueue = (queue, ms) => `${queue}.retry.${delayLabel(ms)}`;
const dlxExchange = (queue) => `${queue}.dlx`;
const dlqQueue = (queue) => `${queue}.dlq`;

const DEFAULT_DELAYS = [1000, 5000, 30000];

const CONSUMERS = [
  {
    service: 'reporting-service',
    queue: 'reporting-service.events',
    routingKeys: [
      ...ORDER_EVENTS.map((event) => rk('commerce', event)),
      ...PRODUCT_EVENTS.map((event) => rk('catalog', event)),
      ...INVENTORY_EVENTS.map((event) => rk('fulfillment', event)),
      ...SHIPMENT_EVENTS.map((event) => rk('fulfillment', event)),
    ],
    delaysMs: DEFAULT_DELAYS,
  },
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
    delaysMs: DEFAULT_DELAYS,
  },
  {
    service: 'notification-service',
    queue: 'notification-service.event-log',
    routingKeys: ['#'], // NEB-72 catch-all
    delaysMs: DEFAULT_DELAYS,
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
    delaysMs: DEFAULT_DELAYS,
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
    delaysMs: DEFAULT_DELAYS,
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
    delaysMs: DEFAULT_DELAYS,
  },
  {
    service: 'identity-service',
    queue: 'identity-service.events',
    routingKeys: [
      rk('auction', 'AuctionPaymentTimeout'),
      rk('user', 'UserRated'),
    ],
    delaysMs: DEFAULT_DELAYS,
  },
  {
    service: 'identity-service',
    queue: 'identity-service.order-completed',
    routingKeys: [rk('commerce', 'OrderCompleted')],
    delaysMs: DEFAULT_DELAYS,
  },
  {
    service: 'fulfillment-service',
    queue: 'fulfillment-service.events',
    routingKeys: [
      rk('commerce', 'OrderPaid'),
      rk('commerce', 'OrderCancelled'),
    ],
    delaysMs: DEFAULT_DELAYS,
  },
];

async function main() {
  const root = path.resolve(__dirname, '..');
  require('dotenv').config({ path: path.join(root, '.env') });

  const url = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
  const conn = await amqp.connect(url);
  // Swallow connection/channel 'error' events so a declaration failure surfaces
  // via the promise rejection below instead of an unhandled-'error' crash.
  conn.on('error', () => {});
  const ch = await conn.createChannel();
  ch.on('error', () => {});

  try {
    await ch.assertExchange(EXCHANGE_EVENTS, 'topic', {
      durable: true,
      alternateExchange: EXCHANGE_ALTERNATE,
    });
    await ch.assertExchange(EXCHANGE_ALTERNATE, 'fanout', { durable: true });
    await ch.assertQueue(QUEUE_UNROUTED, {
      durable: true,
      arguments: { 'x-queue-type': 'quorum' },
    });
    await ch.bindQueue(QUEUE_UNROUTED, EXCHANGE_ALTERNATE, '');

    for (const c of CONSUMERS) {
      await ch.assertQueue(c.queue, {
        durable: true,
        arguments: {
          'x-queue-type': 'quorum',
          'x-dead-letter-exchange': dlxExchange(c.queue),
          'x-dead-letter-routing-key': DLQ_ROUTING_KEY,
        },
      });
      for (const key of c.routingKeys) {
        await ch.bindQueue(c.queue, EXCHANGE_EVENTS, key);
      }

      await ch.assertExchange(retryExchange(c.queue), 'direct', {
        durable: true,
      });
      for (const ms of c.delaysMs) {
        const q = retryQueue(c.queue, ms);
        await ch.assertQueue(q, {
          durable: true,
          arguments: {
            'x-message-ttl': ms,
            'x-dead-letter-exchange': '',
            'x-dead-letter-routing-key': c.queue,
          },
        });
        await ch.bindQueue(q, retryExchange(c.queue), delayLabel(ms));
      }

      await ch.assertExchange(dlxExchange(c.queue), 'direct', {
        durable: true,
      });
      await ch.assertQueue(dlqQueue(c.queue), {
        durable: true,
        arguments: { 'x-queue-type': 'quorum' },
      });
      await ch.bindQueue(
        dlqQueue(c.queue),
        dlxExchange(c.queue),
        DLQ_ROUTING_KEY,
      );
    }
  } catch (err) {
    console.error('[rabbitmq:setup] FAILED:', err?.message || err);
    console.error(
      '[rabbitmq:setup] Hint: this usually means a queue/exchange already exists with different arguments (e.g. retry/DLQ names colliding across source queues).',
    );
    process.exit(1);
  } finally {
    await ch.close().catch(() => undefined);
    await conn.close().catch(() => undefined);
  }

  console.log('[rabbitmq:setup] Topology declared successfully.');
}

// Exported for the drift-guard spec; only runs the declaration when invoked
// as a script (npm run rabbitmq:setup).
module.exports = {
  EXCHANGE_EVENTS,
  EXCHANGE_ALTERNATE,
  QUEUE_UNROUTED,
  DLQ_ROUTING_KEY,
  ALL_EVENTS,
  PRODUCT_EVENTS,
  ORDER_EVENTS,
  INVENTORY_EVENTS,
  SHIPMENT_EVENTS,
  SYSTEM_EVENTS,
  DEFAULT_DELAYS,
  CONSUMERS,
  delayLabel,
  retryExchange,
  retryQueue,
  dlxExchange,
  dlqQueue,
};

if (require.main === module) {
  main().catch((err) => {
    console.error('[rabbitmq:setup] FAILED:', err?.message || err);
    process.exit(1);
  });
}
