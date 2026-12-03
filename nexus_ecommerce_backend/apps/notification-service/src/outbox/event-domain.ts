import {
  defaultEventRegistry,
  domainForProducer,
  type EventRegistry,
} from '@nexus/event-bus';

/**
 * Routing-key domain resolution (NEB-77).
 *
 * The domain always comes from the REGISTERED EVENT DEFINITION producer mapped
 * through `domainForProducer` — never from the envelope producer and never by
 * treating a producer name as a domain. The two differ (`identity-service` ->
 * `user`) and System events such as MessageBrokerUnavailable are registered
 * with the any-service marker and map to `system`.
 */
export class EventDomainUnresolvedError extends Error {
  public readonly errorCode = 'EVENT_DOMAIN_UNRESOLVED';

  constructor(eventType: string, eventVersion: number) {
    super(
      `No event definition registered for ${eventType} v${eventVersion}; cannot resolve its routing-key domain.`,
    );
    this.name = 'EventDomainUnresolvedError';
  }
}

export function resolveEventDomain(
  eventType: string,
  eventVersion: number,
  registry: Pick<EventRegistry, 'get'> = defaultEventRegistry,
): string {
  const definition = registry.get(eventType, eventVersion);
  if (!definition)
    throw new EventDomainUnresolvedError(eventType, eventVersion);
  return domainForProducer(definition.producer);
}
