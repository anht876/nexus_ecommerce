import { Injectable } from '@nestjs/common';
// DataSource must be a value import: emitDecoratorMetadata needs the runtime
// class for NestJS constructor injection.
import { DataSource, type EntityManager } from 'typeorm';

export interface ProcessedMessageMeta {
  readonly eventType: string;
  readonly traceId?: string | null;
}

export interface RunOnceResult<T> {
  readonly duplicate: boolean;
  readonly result?: T;
}

/**
 * Idempotency store backed by the processed_messages table
 * (UNIQUE (message_id, consumer_name)).
 *
 * The claim row is inserted with ON CONFLICT DO NOTHING inside the SAME
 * transaction as the handler's side effects: if the handler fails, the claim
 * rolls back and the message can be retried; if it commits, redelivery is
 * detected atomically even under concurrent consumers.
 */
@Injectable()
export class ProcessedMessagesRepository {
  constructor(private readonly db: DataSource) {}

  async runOnce<T>(
    messageId: string,
    consumerName: string,
    meta: ProcessedMessageMeta,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<RunOnceResult<T>> {
    return this.db.transaction(async (manager) => {
      const claimed = (await manager.query(
        `INSERT INTO processed_messages (message_id, consumer_name, event_type, trace_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (message_id, consumer_name) DO NOTHING
         RETURNING id`,
        [messageId, consumerName, meta.eventType, meta.traceId ?? null],
      )) as unknown[];

      if (claimed.length === 0) {
        return { duplicate: true };
      }
      const result = await work(manager);
      return { duplicate: false, result };
    });
  }
}
