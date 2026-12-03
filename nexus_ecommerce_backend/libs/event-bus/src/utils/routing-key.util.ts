import {
  SYSTEM_DOMAIN,
  producerDomain,
} from '../constants/domains.constant.js';
import { ANY_NEXUS_SERVICE_PRODUCER } from '../schemas/events/stub-events.event.js';

/**
 * Builds a RabbitMQ topic routing key from a domain and an event type:
 * `{domain}.{EventType}` (e.g. `auction.BidPlaced`). The payload schema version
 * is intentionally NOT part of the key so consumers stay decoupled from
 * contract versioning.
 */
export function buildRoutingKey(domain: string, eventType: string): string {
  return `${domain}.${eventType}`;
}

/**
 * Resolves the routing-key domain of an event DEFINITION producer (the
 * `producer` field of a registered EventDefinition, not an envelope producer).
 *
 * System-domain events are registered with the ANY_NEXUS_SERVICE_PRODUCER
 * metadata marker because any of the 8 services may emit them, so they map to
 * SYSTEM_DOMAIN. Every other producer maps through PRODUCER_DOMAINS. Callers
 * must use this instead of treating a producer name as a domain: they differ
 * (identity-service -> user) and system events have no producer-shaped domain.
 */
export function domainForProducer(producer: string): string {
  return producer === ANY_NEXUS_SERVICE_PRODUCER
    ? SYSTEM_DOMAIN
    : producerDomain(producer);
}
