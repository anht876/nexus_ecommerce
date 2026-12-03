export {
  EXCHANGE_EVENTS,
  EXCHANGE_ALTERNATE,
  QUEUE_UNROUTED,
  DLQ_ROUTING_KEY,
  RETRY_COUNT_HEADER,
  DEFAULT_RETRY_PROFILE,
  CRITICAL_RETRY_PROFILE,
  RETRY_PROFILES,
  delayLabel,
  type RetryProfile,
} from './constants.js';

export {
  PRODUCT_EVENTS,
  ORDER_EVENTS,
  INVENTORY_EVENTS,
  SHIPMENT_EVENTS,
  SYSTEM_EVENTS,
  ALL_EVENTS,
  LOG_ONLY_EVENTS,
  type DomainEvents,
  retryExchange,
  retryQueue,
  dlxExchange,
  dlqQueue,
  CONSUMER_TOPOLOGY,
  type ConsumerTopology,
} from './topology.js';

export { RabbitMQConnection } from './rabbitmq.connection.js';
export type {
  ConnectionState,
  RabbitMQConnectionOptions,
} from './rabbitmq.connection.js';
export { RabbitMQPublisher } from './publisher.service.js';
export { RabbitMQConsumer, type ConsumeOptions } from './consumer.service.js';
export { declareTopology } from './topology-setup.js';
export {
  RabbitMQModule,
  type RabbitMQModuleOptions,
} from './rabbitmq.module.js';
export { loadRabbitMQConfig, type RabbitMQConfig } from './config.js';
export {
  computeBackoffDelay,
  systemBackoffTimer,
  DEFAULT_BACKOFF_BASE_MS,
  DEFAULT_BACKOFF_MAX_MS,
  DEFAULT_BACKOFF_JITTER_RATIO,
  type BackoffOptions,
  type BackoffTimer,
  type TimerLike,
} from './backoff.js';
export {
  BrokerHealthMonitor,
  BROKER_FAILURE_REASON,
  DEFAULT_BROKER_HEALTH_OPTIONS,
  toBrokerFailureReason,
  type BrokerHealthState,
  type BrokerHealthMetrics,
  type BrokerHealthTransition,
  type BrokerHealthMonitorOptions,
  type BrokerProbeResult,
  type BrokerFailureReasonCode,
} from './broker-health.js';
export {
  DefaultBrokerAvailabilityGate,
  type BrokerAvailabilityGate,
  type AvailabilityListener,
} from './availability-gate.js';
export {
  getQueueDepth,
  getQueueDepths,
  type QueueDepth,
} from './queue-info.js';
export type {
  MessageHandler,
  MessageOutcome,
  MessageIdempotency,
} from './interfaces.js';
