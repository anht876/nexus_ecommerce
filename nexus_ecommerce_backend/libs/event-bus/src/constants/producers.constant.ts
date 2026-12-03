/**
 * Standard microservice producers in Project Nexus.
 */
export const NEXUS_PRODUCERS = [
  'api-gateway',
  'identity-service',
  'catalog-service',
  'commerce-service',
  'auction-service',
  'fulfillment-service',
  'notification-service',
  'reporting-service',
] as const;

export type NexusProducer = (typeof NEXUS_PRODUCERS)[number];

/**
 * Checks if a string is a recognized Project Nexus producer.
 */
export function isValidProducer(producer: string): boolean {
  return NEXUS_PRODUCERS.includes(producer as NexusProducer);
}
