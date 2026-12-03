/**
 * Standard event names as specified in the SRS Event Message Table (64 events)
 * and system architecture. Event types must be PascalCase and represent an
 * action or state change that already happened.
 */
export const EVENT_NAMES = {
  // User / IAM Domain
  USER_REGISTERED: 'UserRegistered',
  USER_UPDATED: 'UserUpdated',
  USER_DELETED: 'UserDeleted',
  USER_PASSWORD_CHANGED: 'UserPasswordChanged',
  USER_PASSWORD_RESET: 'UserPasswordReset',
  USER_LOGGED_IN: 'UserLoggedIn',
  USER_LOGGED_OUT: 'UserLoggedOut',
  USER_ROLE_ASSIGNED: 'UserRoleAssigned',

  // Reputation Domain
  USER_RATED: 'UserRated',
  REPUTATION_SCORE_UPDATED: 'ReputationScoreUpdated',
  REPUTATION_PENALTY_APPLIED: 'ReputationPenaltyApplied',
  TRUST_LEVEL_CHANGED: 'TrustLevelChanged',

  // Catalog Domain
  PRODUCT_CREATED: 'ProductCreated',
  PRODUCT_UPDATED: 'ProductUpdated',
  PRODUCT_DELETED: 'ProductDeleted',
  PRODUCT_STATUS_CHANGED: 'ProductStatusChanged',
  CATEGORY_CREATED: 'CategoryCreated',
  CATEGORY_UPDATED: 'CategoryUpdated',
  CATEGORY_DELETED: 'CategoryDeleted',

  // Commerce Domain
  CART_CREATED: 'CartCreated',
  CART_ITEM_ADDED: 'CartItemAdded',
  CART_ITEM_UPDATED: 'CartItemUpdated',
  CART_ITEM_REMOVED: 'CartItemRemoved',
  CART_EXPIRED: 'CartExpired',
  CHECKOUT_STARTED: 'CheckoutStarted',
  ORDER_CREATED: 'OrderCreated',
  ORDER_CANCELLED: 'OrderCancelled',
  ORDER_PAID: 'OrderPaid',
  ORDER_PAYMENT_FAILED: 'OrderPaymentFailed',
  ORDER_COMPLETED: 'OrderCompleted',
  ORDER_REFUND_REQUESTED: 'OrderRefundRequested',
  ORDER_REFUND_COMPLETED: 'OrderRefundCompleted',

  // Auction Domain
  AUCTION_CREATED: 'AuctionCreated',
  AUCTION_SCHEDULED: 'AuctionScheduled',
  AUCTION_STARTED: 'AuctionStarted',
  BID_PLACED: 'BidPlaced',
  OUTBID: 'Outbid',
  AUCTION_CANCELLED: 'AuctionCancelled',
  AUCTION_ENDED: 'AuctionEnded',
  AUCTION_WON: 'AuctionWon',
  AUCTION_FAILED: 'AuctionFailed',
  AUCTION_PAYMENT_TIMEOUT: 'AuctionPaymentTimeout',
  AUCTION_SETTLED: 'AuctionSettled',

  // Fulfillment Domain
  INVENTORY_CHECKED: 'InventoryChecked',
  INVENTORY_RESERVED: 'InventoryReserved',
  INVENTORY_RELEASED: 'InventoryReleased',
  INVENTORY_COMMITTED: 'InventoryCommitted',
  INVENTORY_ADJUSTED: 'InventoryAdjusted',
  INVENTORY_RESERVATION_EXPIRED: 'InventoryReservationExpired',
  SHIPPING_QUOTE_REQUESTED: 'ShippingQuoteRequested',
  SHIPMENT_CREATED: 'ShipmentCreated',
  SHIPMENT_PICKED_UP: 'ShipmentPickedUp',
  SHIPMENT_IN_TRANSIT: 'ShipmentInTransit',
  SHIPMENT_DELIVERED: 'ShipmentDelivered',
  SHIPMENT_FAILED: 'ShipmentFailed',
  SHIPMENT_RETURNED: 'ShipmentReturned',

  // Notification Domain
  NOTIFICATION_CREATED: 'NotificationCreated',
  NOTIFICATION_SENT: 'NotificationSent',
  NOTIFICATION_FAILED: 'NotificationFailed',

  // System Domain
  SYSTEM_CONFIG_UPDATED: 'SystemConfigUpdated',
  SYSTEM_HEALTH_CHECK_FAILED: 'SystemHealthCheckFailed',
  SYSTEM_HEALTH_CHECK_RECOVERED: 'SystemHealthCheckRecovered',
  MESSAGE_BROKER_UNAVAILABLE: 'MessageBrokerUnavailable',
  MESSAGE_BROKER_RECOVERED: 'MessageBrokerRecovered',

  // Legacy names NOT in the SRS Event Message Table (64 events).
  // Kept temporarily for backward compatibility; not registered in the registry.
  // NEEDS CONFIRMATION: remove once no consumer references them.
  ORDER_REFUNDED: 'OrderRefunded',
  SHIPMENT_STATUS_UPDATED: 'ShipmentStatusUpdated',
} as const;

export type EventName = (typeof EVENT_NAMES)[keyof typeof EVENT_NAMES];

/**
 * The 64 event names exactly as listed in the SRS Event Message Table.
 */
export const SRS_EVENT_NAMES: readonly string[] = [
  // User/IAM
  'UserRegistered',
  'UserUpdated',
  'UserDeleted',
  'UserPasswordChanged',
  'UserPasswordReset',
  'UserLoggedIn',
  'UserLoggedOut',
  'UserRoleAssigned',
  // Reputation
  'UserRated',
  'ReputationScoreUpdated',
  'ReputationPenaltyApplied',
  'TrustLevelChanged',
  // Catalog
  'ProductCreated',
  'ProductUpdated',
  'ProductDeleted',
  'ProductStatusChanged',
  'CategoryCreated',
  'CategoryUpdated',
  'CategoryDeleted',
  // Commerce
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
  // Auction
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
  // Fulfillment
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
  // Notification
  'NotificationCreated',
  'NotificationSent',
  'NotificationFailed',
  // System
  'SystemConfigUpdated',
  'SystemHealthCheckFailed',
  'SystemHealthCheckRecovered',
  'MessageBrokerUnavailable',
  'MessageBrokerRecovered',
];
