import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type OutboxStatus = 'PENDING' | 'PUBLISHED' | 'FAILED';

@Entity({ name: 'outbox' })
@Index('idx_outbox_pending_relay', ['status', 'createdAt'])
export class OutboxEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'varchar',
    length: 120,
    name: 'aggregate_id',
  })
  aggregateId!: string;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'event_type',
  })
  eventType!: string;

  @Column({
    type: 'int',
    default: 1,
    name: 'event_version',
  })
  eventVersion!: number;

  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>;

  @Column({ type: 'int', nullable: true, name: 'aggregate_sequence' })
  aggregateSequence!: number | null;

  @Column({
    type: 'varchar',
    length: 20,
    default: 'PENDING',
  })
  status!: OutboxStatus;

  @Column({
    type: 'int',
    default: 0,
    name: 'retry_count',
  })
  retryCount!: number;

  @Column({
    type: 'text',
    nullable: true,
    name: 'last_error',
  })
  lastError!: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @Column({
    type: 'timestamptz',
    nullable: true,
    name: 'published_at',
  })
  publishedAt!: Date | null;
}
