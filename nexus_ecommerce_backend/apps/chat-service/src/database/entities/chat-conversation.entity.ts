import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Unique,
} from 'typeorm';

export type ChatConversationStatus = 'OPEN' | 'CLOSED';
export type ChatContextType = 'GENERAL' | 'PRODUCT';

@Entity({ name: 'chat_conversations' })
@Unique('uq_chat_conversations_parties_context', [
  'buyerId',
  'sellerId',
  'contextKey',
])
@Check('chk_chat_conversations_distinct_parties', 'buyer_id <> seller_id')
@Check('chk_chat_conversations_status', "status IN ('OPEN', 'CLOSED')")
@Check(
  'chk_chat_conversations_context_type',
  "context_type IN ('GENERAL', 'PRODUCT')",
)
@Index('idx_chat_conversations_buyer_activity', [
  'buyerId',
  'buyerArchivedAt',
  'lastMessageAt',
])
@Index('idx_chat_conversations_seller_activity', [
  'sellerId',
  'sellerArchivedAt',
  'lastMessageAt',
])
export class ChatConversationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'buyer_id', type: 'uuid' })
  buyerId!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ name: 'buyer_name', type: 'varchar', length: 200 })
  buyerName!: string;

  @Column({ name: 'seller_name', type: 'varchar', length: 200 })
  sellerName!: string;

  @Column({
    name: 'context_type',
    type: 'varchar',
    length: 16,
    default: 'GENERAL',
  })
  contextType!: ChatContextType;

  @Column({ name: 'context_id', type: 'uuid', nullable: true })
  contextId!: string | null;

  /** Stable non-null unique key; GENERAL also deduplicates a context-free thread. */
  @Column({
    name: 'context_key',
    type: 'varchar',
    length: 80,
    default: 'GENERAL',
  })
  contextKey!: string;

  @Column({
    name: 'context_title',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  contextTitle!: string | null;

  @Column({ type: 'varchar', length: 16, default: 'OPEN' })
  status!: ChatConversationStatus;

  @Column({ name: 'last_message_id', type: 'uuid', nullable: true })
  lastMessageId!: string | null;

  @Column({ name: 'last_message_at', type: 'timestamptz', nullable: true })
  lastMessageAt!: Date | null;

  @Column({
    name: 'last_message_preview',
    type: 'varchar',
    length: 300,
    nullable: true,
  })
  lastMessagePreview!: string | null;

  @Column({ name: 'buyer_last_read_at', type: 'timestamptz', nullable: true })
  buyerLastReadAt!: Date | null;

  @Column({ name: 'seller_last_read_at', type: 'timestamptz', nullable: true })
  sellerLastReadAt!: Date | null;

  @Column({ name: 'buyer_archived_at', type: 'timestamptz', nullable: true })
  buyerArchivedAt!: Date | null;

  @Column({ name: 'seller_archived_at', type: 'timestamptz', nullable: true })
  sellerArchivedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
