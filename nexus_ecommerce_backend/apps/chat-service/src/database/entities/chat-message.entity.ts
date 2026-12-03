import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type ChatMessageType = 'TEXT' | 'EMOJI' | 'ATTACHMENT' | 'PRODUCT';

export interface ChatAttachmentRecord {
  id: string;
  originalName: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  isImage: boolean;
  createdAt: string;
}

export interface ChatProductSnapshot {
  id: string;
  name: string;
  brand: string | null;
  description: string | null;
  status: 'ACTIVE';
  sellerId: string;
  price: number | null;
  currency: string;
  imageUrl: string | null;
  skuCodes: string[];
}

@Entity({ name: 'chat_messages' })
@Index('idx_chat_messages_conversation_created', [
  'conversationId',
  'createdAt',
])
@Index('idx_chat_messages_unread', ['conversationId', 'senderId', 'readAt'])
export class ChatMessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'conversation_id', type: 'uuid' })
  conversationId!: string;

  @Column({ name: 'sender_id', type: 'uuid' })
  senderId!: string;

  @Column({ name: 'sender_name', type: 'varchar', length: 200 })
  senderName!: string;

  @Column({
    name: 'client_message_id',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  clientMessageId!: string | null;

  @Column({
    name: 'message_type',
    type: 'varchar',
    length: 16,
    default: 'TEXT',
  })
  messageType!: ChatMessageType;

  /** Plain Unicode text only; the UI must render this as text, never as HTML. */
  @Column({ type: 'text' })
  content!: string;

  @Column({ name: 'attachments', type: 'jsonb', default: () => "'[]'::jsonb" })
  attachments!: ChatAttachmentRecord[];

  @Column({ name: 'product_id', type: 'uuid', nullable: true })
  productId!: string | null;

  @Column({ name: 'product_snapshot', type: 'jsonb', nullable: true })
  productSnapshot!: ChatProductSnapshot | null;

  @Column({ name: 'edited_at', type: 'timestamptz', nullable: true })
  editedAt!: Date | null;

  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', precision: 3 })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', precision: 3 })
  updatedAt!: Date;
}
