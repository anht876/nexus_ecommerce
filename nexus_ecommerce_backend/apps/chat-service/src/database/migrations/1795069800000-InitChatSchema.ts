import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Chat-owned schema. Identity and Catalog IDs are intentionally not foreign keys across databases. */
export class InitChatSchema1795069800000 implements MigrationInterface {
  name = 'InitChatSchema1795069800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE chat_conversations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        buyer_id uuid NOT NULL,
        seller_id uuid NOT NULL,
        buyer_name varchar(200) NOT NULL,
        seller_name varchar(200) NOT NULL,
        context_type varchar(16) NOT NULL DEFAULT 'GENERAL',
        context_id uuid,
        context_key varchar(80) NOT NULL DEFAULT 'GENERAL',
        context_title varchar(200),
        status varchar(16) NOT NULL DEFAULT 'OPEN',
        last_message_id uuid,
        last_message_at timestamptz,
        last_message_preview varchar(300),
        buyer_last_read_at timestamptz,
        seller_last_read_at timestamptz,
        buyer_archived_at timestamptz,
        seller_archived_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_chat_conversations_distinct_parties CHECK (buyer_id <> seller_id),
        CONSTRAINT chk_chat_conversations_status CHECK (status IN ('OPEN', 'CLOSED')),
        CONSTRAINT chk_chat_conversations_context_type CHECK (context_type IN ('GENERAL', 'PRODUCT')),
        CONSTRAINT chk_chat_conversations_context_pair CHECK (
          (context_type = 'GENERAL' AND context_id IS NULL AND context_key = 'GENERAL') OR
          (context_type = 'PRODUCT' AND context_id IS NOT NULL AND context_key = 'PRODUCT:' || context_id::text)
        ),
        CONSTRAINT uq_chat_conversations_parties_context UNIQUE (buyer_id, seller_id, context_key)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX idx_chat_conversations_buyer_activity
      ON chat_conversations (buyer_id, buyer_archived_at, last_message_at DESC NULLS LAST, created_at DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX idx_chat_conversations_seller_activity
      ON chat_conversations (seller_id, seller_archived_at, last_message_at DESC NULLS LAST, created_at DESC)
    `);

    await queryRunner.query(`
      CREATE TABLE chat_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
        sender_id uuid NOT NULL,
        sender_name varchar(200) NOT NULL,
        client_message_id varchar(100),
        content text NOT NULL,
        edited_at timestamptz,
        deleted_at timestamptz,
        read_at timestamptz,
        created_at timestamptz(3) NOT NULL DEFAULT now(),
        updated_at timestamptz(3) NOT NULL DEFAULT now(),
        CONSTRAINT chk_chat_messages_content_length CHECK (char_length(content) BETWEEN 1 AND 5000)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX idx_chat_messages_conversation_created
      ON chat_messages (conversation_id, created_at DESC, id DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX idx_chat_messages_unread
      ON chat_messages (conversation_id, sender_id, read_at) WHERE read_at IS NULL AND deleted_at IS NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_chat_messages_client_id
      ON chat_messages (conversation_id, sender_id, client_message_id)
      WHERE client_message_id IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE TABLE chat_blocks (
        conversation_id uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
        user_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (conversation_id, user_id)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_chat_blocks_user ON chat_blocks (user_id)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS chat_blocks');
    await queryRunner.query('DROP TABLE IF EXISTS chat_messages');
    await queryRunner.query('DROP TABLE IF EXISTS chat_conversations');
  }
}
