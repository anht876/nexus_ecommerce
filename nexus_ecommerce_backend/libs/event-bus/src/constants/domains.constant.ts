/**
 * Canonical short domain for each Nexus producer, used to build RabbitMQ
 * routing keys. `identity-service` maps to `user` per the SRS event catalog.
 */
export const PRODUCER_DOMAINS: Readonly<Record<string, string>> = {
  'api-gateway': 'gateway',
  'identity-service': 'user',
  'catalog-service': 'catalog',
  'commerce-service': 'commerce',
  'auction-service': 'auction',
  'fulfillment-service': 'fulfillment',
  'notification-service': 'notification',
  'reporting-service': 'reporting',
};

/** Domain used by cross-cutting/system events that any service may emit. */
export const SYSTEM_DOMAIN = 'system';

/**
 * Resolves the routing-key domain for a producer. Unknown producers fall back
 * to the producer name with a trailing `-service` stripped.
 */
export function producerDomain(producer: string): string {
  return PRODUCER_DOMAINS[producer] ?? producer.replace(/-service$/, '');
}
