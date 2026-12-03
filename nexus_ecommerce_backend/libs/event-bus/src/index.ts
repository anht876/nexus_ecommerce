/**
 * Project Nexus — Event Bus Core Library
 * Standard Event Envelope and Versioned Event Registry for RabbitMQ Microservices Communication.
 */

// Interfaces
export type {
  EventEnvelope,
  CreateEnvelopeParams,
} from './interfaces/event-envelope.interface.js';
export type {
  EventDefinition,
  RegisterEventOptions,
} from './interfaces/event-definition.interface.js';

// Errors
export { EventRegistryError } from './errors/event-registry.error.js';
export { UnknownEventError } from './errors/unknown-event.error.js';
export { UnsupportedEventVersionError } from './errors/unsupported-version.error.js';
export {
  EventEnvelopeValidationError,
  EventPayloadValidationError,
} from './errors/event-validation.error.js';
export { SensitiveDataDetectedError } from './errors/sensitive-data.error.js';

// Constants
export {
  EVENT_NAMES,
  SRS_EVENT_NAMES,
  type EventName,
} from './constants/event-names.constant.js';
export {
  NEXUS_PRODUCERS,
  type NexusProducer,
  isValidProducer,
} from './constants/producers.constant.js';
export {
  FORBIDDEN_SENSITIVE_FIELD_PATTERNS,
  isSensitiveFieldName,
} from './constants/sensitive-fields.constant.js';
export {
  PRODUCER_DOMAINS,
  SYSTEM_DOMAIN,
  producerDomain,
} from './constants/domains.constant.js';

// Base Envelope Schema
export {
  EventEnvelopeSchema,
  type RawEventEnvelope,
} from './schemas/envelope.schema.js';

// Event Schemas and Definitions
export {
  BidPlacedPayloadV1Schema,
  type BidPlacedPayloadV1,
  BidPlacedV1Definition,
} from './schemas/events/bid-placed.event.js';
export {
  OutbidPayloadV1Schema,
  type OutbidPayloadV1,
  OutbidV1Definition,
} from './schemas/events/outbid.event.js';
export {
  AuctionWonPayloadV1Schema,
  type AuctionWonPayloadV1,
  AuctionWonV1Definition,
} from './schemas/events/auction-won.event.js';
export {
  AuctionEndedPayloadV1Schema,
  type AuctionEndedPayloadV1,
  AuctionEndedV1Definition,
  AuctionStartedPayloadV1Schema,
  type AuctionStartedPayloadV1,
  AuctionStartedV1Definition,
} from './schemas/events/auction-lifecycle-events.event.js';
export {
  OrderPaidPayloadV1Schema,
  type OrderPaidPayloadV1,
  OrderPaidV1Definition,
} from './schemas/events/order-paid.event.js';
export {
  UserRegisteredPayloadV1Schema,
  type UserRegisteredPayloadV1,
  UserRegisteredV1Definition,
} from './schemas/events/user-registered.event.js';
export {
  ProductCreatedPayloadV1Schema,
  type ProductCreatedPayloadV1,
  ProductCreatedV1Definition,
} from './schemas/events/product-created.event.js';
export {
  ShipmentCreatedPayloadV1Schema,
  type ShipmentCreatedPayloadV1,
  ShipmentCreatedV1Definition,
} from './schemas/events/shipment-created.event.js';
export {
  ShipmentStatusPayloadV1Schema,
  type ShipmentStatusPayloadV1,
  ShipmentPickedUpV1Definition,
  ShipmentInTransitV1Definition,
  ShipmentDeliveredV1Definition,
  ShipmentFailedV1Definition,
  ShipmentReturnedV1Definition,
} from './schemas/events/shipment-status-events.event.js';
export {
  ReputationPenaltyAppliedPayloadV1Schema,
  type ReputationPenaltyAppliedPayloadV1,
  ReputationPenaltyAppliedV1Definition,
  ReputationScoreUpdatedPayloadV1Schema,
  type ReputationScoreUpdatedPayloadV1,
  ReputationScoreUpdatedV1Definition,
  TrustLevelChangedPayloadV1Schema,
  type TrustLevelChangedPayloadV1,
  TrustLevelChangedV1Definition,
  UserDeletedPayloadV1Schema,
  type UserDeletedPayloadV1,
  UserDeletedV1Definition,
  UserUpdatedPayloadV1Schema,
  type UserUpdatedPayloadV1,
  UserUpdatedV1Definition,
} from './schemas/events/reputation-events.event.js';
export {
  SystemConfigUpdatedPayloadV1Schema,
  type SystemConfigUpdatedPayloadV1,
  SystemConfigUpdatedV1Definition,
} from './schemas/events/system-config-updated.event.js';
export {
  STUB_EVENT_DEFINITIONS,
  ANY_NEXUS_SERVICE_PRODUCER,
  type StubEventPayload,
} from './schemas/events/stub-events.event.js';
export {
  InventoryReservationRequestPayloadV1Schema,
  type InventoryReservationRequestPayloadV1,
  InventoryReleaseRequestedV1Definition,
  InventoryCommitRequestedV1Definition,
} from './schemas/events/inventory-reservation-events.event.js';
export {
  BROKER_ID_RABBITMQ,
  MESSAGE_BROKER_FAILURE_REASONS,
  MessageBrokerUnavailablePayloadV1Schema,
  MessageBrokerRecoveredPayloadV1Schema,
  MessageBrokerUnavailableV1Definition,
  MessageBrokerRecoveredV1Definition,
  type MessageBrokerFailureReason,
  type MessageBrokerUnavailablePayloadV1,
  type MessageBrokerRecoveredPayloadV1,
} from './schemas/events/message-broker-health.event.js';

// Registry & Utilities
export {
  EventRegistry,
  defaultEventRegistry,
} from './registry/event.registry.js';
export { buildEventEnvelope } from './utils/envelope.builder.js';
export {
  assertNoSensitiveData,
  findSensitiveFields,
  maskSensitiveData,
} from './utils/sanitizer.util.js';
export {
  buildRoutingKey,
  domainForProducer,
} from './utils/routing-key.util.js';
