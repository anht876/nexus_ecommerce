import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds rich message payloads without rewriting or discarding existing text messages. */
export class AddChatMediaAndProducts1795069800001 implements MigrationInterface {
  name = 'AddChatMediaAndProducts1795069800001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE chat_messages
        ADD COLUMN message_type varchar(16) NOT NULL DEFAULT 'TEXT',
        ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN product_id uuid,
        ADD COLUMN product_snapshot jsonb,
        ADD CONSTRAINT chk_chat_messages_type
          CHECK (message_type IN ('TEXT', 'EMOJI', 'ATTACHMENT', 'PRODUCT')),
        ADD CONSTRAINT chk_chat_messages_attachments_array
          CHECK (jsonb_typeof(attachments) = 'array')
    `);
    await queryRunner.query(`
      CREATE INDEX idx_chat_messages_product
      ON chat_messages (product_id)
      WHERE product_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_chat_messages_product');
    await queryRunner.query(`
      ALTER TABLE chat_messages
        DROP CONSTRAINT IF EXISTS chk_chat_messages_attachments_array,
        DROP CONSTRAINT IF EXISTS chk_chat_messages_type,
        DROP COLUMN IF EXISTS product_snapshot,
        DROP COLUMN IF EXISTS product_id,
        DROP COLUMN IF EXISTS attachments,
        DROP COLUMN IF EXISTS message_type
    `);
  }
}
