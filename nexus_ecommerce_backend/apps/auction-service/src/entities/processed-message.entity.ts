import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

@Entity({ name: 'processed_messages' })
@Unique('uq_processed_messages_message_consumer', ['messageId', 'consumerName'])
export class ProcessedMessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'varchar',
    length: 120,
    name: 'message_id',
  })
  messageId!: string;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'consumer_name',
  })
  consumerName!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'processed_at' })
  processedAt!: Date;
}
