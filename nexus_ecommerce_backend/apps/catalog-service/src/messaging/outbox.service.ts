import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import {
  defaultEventRegistry,
  SensitiveDataDetectedError,
  UnknownEventError,
  EventPayloadValidationError,
  UnsupportedEventVersionError,
} from '@nexus/event-bus';
import { OutboxEventEntity } from '../database/entities/outbox-event.entity.js';

export interface EnqueueOutboxInput<T> {
  eventType: string;
  eventVersion: number;
  aggregateType: 'Product' | 'Category' | string;
  aggregateId: string;
  payload: T;
  traceId?: string;
}

/**
 * NEX-CAT-07 — thin helper that persists an outbox row inside the caller's
 * existing transaction. Domain code MUST call this from the same transaction
 * that mutates the aggregate, so business state and the event log are atomic.
 *
 * The actual RabbitMQ publish is handled later by OutboxPublisherService.
 */
@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  constructor(private readonly db: DataSource) {}

  /**
   * Validates the payload against the registered schema (strict + sensitive-field
   * guard) and writes an outbox row using `manager` — pass the EntityManager from
   * `this.db.transaction(async (manager) => ...)` to preserve atomicity.
   *
   * Throws on:
   *   - unknown eventType / version (register in @nexus/event-bus first),
   *   - payload containing sensitive fields,
   *   - payload failing schema validation,
   *   - any DB error from the outbox insert.
   */
  async enqueue<T>(
    manager: EntityManager,
    input: EnqueueOutboxInput<T>,
  ): Promise<string> {
    let envelope;
    try {
      envelope = defaultEventRegistry.createEvent<T>({
        eventType: input.eventType,
        eventVersion: input.eventVersion,
        producer: 'catalog-service',
        payload: input.payload as T,
        traceId: input.traceId,
      });
    } catch (error) {
      if (
        error instanceof UnknownEventError ||
        error instanceof UnsupportedEventVersionError ||
        error instanceof EventPayloadValidationError ||
        error instanceof SensitiveDataDetectedError
      ) {
        // Surface a stable, actionable message; keeping the typed error lets
        // upstream code decide whether to 500, 4xx, or log.
        this.logger.error(
          `Refusing to enqueue "${input.eventType}" v${input.eventVersion}: ${error.message}`,
        );
      }
      throw error;
    }

    const repo = manager.getRepository(OutboxEventEntity);
    const row = repo.create({
      id: randomUUID(),
      eventId: envelope.eventId,
      eventVersion: envelope.eventVersion,
      traceId: envelope.traceId,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: envelope.eventType,
      payload: envelope.payload as Record<string, unknown>,
      occurredAt: new Date(envelope.timestamp),
    });
    await repo.save(row);

    this.logger.debug(
      `Outbox enqueued ${input.eventType} v${input.eventVersion} for ${input.aggregateType} ${input.aggregateId} (eventId=${envelope.eventId})`,
    );
    return envelope.eventId;
  }
}
