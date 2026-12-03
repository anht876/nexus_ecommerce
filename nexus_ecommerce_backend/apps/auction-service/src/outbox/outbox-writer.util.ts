import { defaultEventRegistry } from '@nexus/event-bus';
import { EntityManager } from 'typeorm';

export interface WriteOutboxParams {
  aggregateId: string;
  eventType: string;
  eventVersion: number;
  payload: Record<string, unknown>;
  aggregateSequence?: number;
}

/**
 * Writes an outbox record (status PENDING) in the same transaction as the
 * domain change, so the event is never lost if the subsequent publish fails.
 */
export async function writeOutbox(
  manager: EntityManager,
  params: WriteOutboxParams,
): Promise<void> {
  const definition = defaultEventRegistry.get(
    params.eventType,
    params.eventVersion,
  );
  if (!definition) {
    throw new Error(
      `Cannot enqueue unregistered event ${params.eventType} v${params.eventVersion}.`,
    );
  }
  if (definition.stub === true) {
    throw new Error(
      `Cannot enqueue stub event ${params.eventType} v${params.eventVersion} before its payload contract is approved.`,
    );
  }
  const envelope = defaultEventRegistry.createEvent({
    eventType: params.eventType,
    eventVersion: params.eventVersion,
    producer: 'auction-service',
    payload: params.payload,
  });
  defaultEventRegistry.parseEvent(envelope);
  await manager.query(
    `INSERT INTO outbox
       (aggregate_id, event_type, event_version, payload, aggregate_sequence)
     VALUES($1, $2, $3, $4::jsonb, $5)`,
    [
      params.aggregateId,
      params.eventType,
      params.eventVersion,
      JSON.stringify(envelope.payload),
      params.aggregateSequence ?? null,
    ],
  );
}

export interface WriteAuctionAuditParams {
  auctionId: string | null;
  actorId: string | null;
  action: string;
  details?: Record<string, unknown>;
}

/** Writes an append-only audit record for an important action. */
export async function writeAuctionAudit(
  manager: EntityManager,
  params: WriteAuctionAuditParams,
): Promise<void> {
  await manager.query(
    `INSERT INTO auction_audit(auction_id, actor_id, action, details)
     VALUES($1, $2, $3, $4::jsonb)`,
    [
      params.auctionId,
      params.actorId,
      params.action,
      JSON.stringify(params.details ?? {}),
    ],
  );
}

/** Detects PostgreSQL unique-violation errors (code 23505). */
export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const candidate = error as { code?: string; driverError?: { code?: string } };
  return candidate.code === '23505' || candidate.driverError?.code === '23505';
}
