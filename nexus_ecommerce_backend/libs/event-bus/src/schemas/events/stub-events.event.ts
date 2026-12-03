import { z } from 'zod';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

/**
 * Stub definitions for SRS Event Message Table events whose payload contract
 * is not finalized yet.
 *
 * Each stub validates only the primary object id and uses `.passthrough()` so
 * consumers tolerate extra fields (publish remains strict via the registry).
 * Every stub description carries a "NEEDS CONFIRMATION with the owning service
 * team" marker: the payload contract must be reviewed with that team (SRS
 * section 4.2) before it is finalized.
 *
 * System-domain events may be emitted by any of the 8 Nexus services (each
 * service detects its own broker/health failures), so their producer field is
 * the metadata marker ANY_NEXUS_SERVICE_PRODUCER. The envelope schema still
 * only accepts the 8 real service names at publish/consume time.
 */

export type StubEventPayload = Record<string, unknown>;

interface StubSpec {
  readonly eventType: string;
  readonly producer: string;
  readonly primaryIdField: string;
  readonly when: string;
  /** Extra note appended to the description (e.g. producer open questions). */
  readonly note?: string;
}

/**
 * Metadata marker for events any of the 8 Nexus services may emit. Not a valid
 * envelope producer value on purpose: the emitting service must put its own
 * name in the envelope.
 */
export const ANY_NEXUS_SERVICE_PRODUCER = 'any-nexus-service';

const STUB_SPECS: readonly StubSpec[] = [
  // User / IAM (identity-service)
  {
    eventType: 'UserPasswordChanged',
    producer: 'identity-service',
    primaryIdField: 'userId',
    when: 'a user changes their password',
  },
  {
    eventType: 'UserPasswordReset',
    producer: 'identity-service',
    primaryIdField: 'userId',
    when: 'a user password reset completes',
  },
  {
    eventType: 'UserLoggedIn',
    producer: 'identity-service',
    primaryIdField: 'userId',
    when: 'a user logs in',
  },
  {
    eventType: 'UserLoggedOut',
    producer: 'identity-service',
    primaryIdField: 'userId',
    when: 'a user logs out',
  },
  {
    eventType: 'UserRoleAssigned',
    producer: 'identity-service',
    primaryIdField: 'userId',
    when: 'a role is assigned to a user',
  },

  // Reputation (identity-service)
  {
    eventType: 'UserRated',
    producer: 'identity-service',
    primaryIdField: 'userId',
    when: 'a user receives a rating',
  },

  // Catalog (catalog-service)
  {
    eventType: 'ProductUpdated',
    producer: 'catalog-service',
    primaryIdField: 'productId',
    when: 'a product is updated',
  },
  {
    eventType: 'ProductDeleted',
    producer: 'catalog-service',
    primaryIdField: 'productId',
    when: 'a product is deleted',
  },
  {
    eventType: 'ProductStatusChanged',
    producer: 'catalog-service',
    primaryIdField: 'productId',
    when: 'a product status changes',
  },
  {
    eventType: 'CategoryCreated',
    producer: 'catalog-service',
    primaryIdField: 'categoryId',
    when: 'a category is created',
  },
  {
    eventType: 'CategoryUpdated',
    producer: 'catalog-service',
    primaryIdField: 'categoryId',
    when: 'a category is updated',
  },
  {
    eventType: 'CategoryDeleted',
    producer: 'catalog-service',
    primaryIdField: 'categoryId',
    when: 'a category is deleted',
  },

  // Commerce (commerce-service)
  {
    eventType: 'CartCreated',
    producer: 'commerce-service',
    primaryIdField: 'cartId',
    when: 'a cart is created',
  },
  {
    eventType: 'CartItemAdded',
    producer: 'commerce-service',
    primaryIdField: 'cartId',
    when: 'an item is added to a cart',
  },
  {
    eventType: 'CartItemUpdated',
    producer: 'commerce-service',
    primaryIdField: 'cartId',
    when: 'a cart item is updated',
  },
  {
    eventType: 'CartItemRemoved',
    producer: 'commerce-service',
    primaryIdField: 'cartId',
    when: 'an item is removed from a cart',
  },
  {
    eventType: 'CartExpired',
    producer: 'commerce-service',
    primaryIdField: 'cartId',
    when: 'a cart expires',
  },
  {
    eventType: 'CheckoutStarted',
    producer: 'commerce-service',
    primaryIdField: 'cartId',
    when: 'checkout starts for a cart',
  },
  {
    eventType: 'OrderCancelled',
    producer: 'commerce-service',
    primaryIdField: 'orderId',
    when: 'an order is cancelled',
  },
  {
    eventType: 'OrderPaymentFailed',
    producer: 'commerce-service',
    primaryIdField: 'orderId',
    when: 'an order payment fails',
  },
  {
    eventType: 'OrderRefundRequested',
    producer: 'commerce-service',
    primaryIdField: 'orderId',
    when: 'a refund is requested for an order',
  },
  {
    eventType: 'OrderRefundCompleted',
    producer: 'commerce-service',
    primaryIdField: 'orderId',
    when: 'an order refund completes',
  },

  // Auction (auction-service)
  {
    eventType: 'AuctionCreated',
    producer: 'auction-service',
    primaryIdField: 'auctionId',
    when: 'an auction is created',
  },
  {
    eventType: 'AuctionScheduled',
    producer: 'auction-service',
    primaryIdField: 'auctionId',
    when: 'an auction is scheduled',
  },
  {
    eventType: 'AuctionCancelled',
    producer: 'auction-service',
    primaryIdField: 'auctionId',
    when: 'an auction is cancelled',
  },

  // Fulfillment (fulfillment-service)
  {
    eventType: 'InventoryChecked',
    producer: 'fulfillment-service',
    primaryIdField: 'productId',
    when: 'inventory availability is checked',
  },
  {
    eventType: 'InventoryReserved',
    producer: 'fulfillment-service',
    primaryIdField: 'reservationId',
    when: 'inventory is reserved',
  },
  {
    eventType: 'InventoryReleased',
    producer: 'fulfillment-service',
    primaryIdField: 'reservationId',
    when: 'an inventory reservation is released',
  },
  {
    eventType: 'InventoryCommitted',
    producer: 'fulfillment-service',
    primaryIdField: 'reservationId',
    when: 'an inventory reservation is committed',
  },
  {
    eventType: 'InventoryAdjusted',
    producer: 'fulfillment-service',
    primaryIdField: 'inventoryId',
    when: 'inventory is adjusted manually',
  },
  {
    eventType: 'InventoryReservationExpired',
    producer: 'fulfillment-service',
    primaryIdField: 'reservationId',
    when: 'an inventory reservation expires',
  },
  {
    eventType: 'ShippingQuoteRequested',
    producer: 'fulfillment-service',
    primaryIdField: 'quoteId',
    when: 'a shipping quote is requested',
  },

  // Notification (notification-service)
  {
    eventType: 'NotificationCreated',
    producer: 'notification-service',
    primaryIdField: 'notificationId',
    when: 'a notification is created',
  },
  {
    eventType: 'NotificationSent',
    producer: 'notification-service',
    primaryIdField: 'notificationId',
    when: 'a notification is sent',
  },
  {
    eventType: 'NotificationFailed',
    producer: 'notification-service',
    primaryIdField: 'notificationId',
    when: 'a notification fails to send',
  },

  // System (any of the 8 Nexus services may emit these)
  {
    eventType: 'SystemHealthCheckFailed',
    producer: ANY_NEXUS_SERVICE_PRODUCER,
    primaryIdField: 'serviceId',
    when: 'a system health check fails',
  },
  {
    eventType: 'SystemHealthCheckRecovered',
    producer: ANY_NEXUS_SERVICE_PRODUCER,
    primaryIdField: 'serviceId',
    when: 'a system health check recovers',
  },
  // MessageBrokerUnavailable / MessageBrokerRecovered are NO LONGER stubs:
  // NEB-77 finalized their payload contracts in message-broker-health.event.ts.
];

function buildStubDefinition(
  spec: StubSpec,
): EventDefinition<StubEventPayload> {
  const schema = z
    .object({
      [spec.primaryIdField]: z.string().min(1, {
        message: `${spec.primaryIdField} must be a non-empty string`,
      }),
    })
    .passthrough();

  return {
    eventType: spec.eventType,
    eventVersion: 1,
    producer: spec.producer,
    schema,
    stub: true,
    description: `Stub for ${spec.eventType}, emitted when ${spec.when}. Payload contract NEEDS CONFIRMATION with the owning service team; only ${spec.primaryIdField} is validated, extra fields are tolerated on consume.${
      spec.note ? ` ${spec.note}` : ''
    }`,
  };
}

/**
 * All stub definitions, one per SRS event that has no finalized schema yet.
 */
export const STUB_EVENT_DEFINITIONS: ReadonlyArray<
  EventDefinition<StubEventPayload>
> = STUB_SPECS.map(buildStubDefinition);
