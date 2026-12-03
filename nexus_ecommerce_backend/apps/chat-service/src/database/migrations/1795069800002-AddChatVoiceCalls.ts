import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Stores call lifecycle only; audio/video media is transported by browser WebRTC, not this API. */
export class AddChatVoiceCalls1795069800002 implements MigrationInterface {
  name = 'AddChatVoiceCalls1795069800002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE chat_calls (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
        caller_id uuid NOT NULL,
        callee_id uuid NOT NULL,
        status varchar(16) NOT NULL,
        expires_at timestamptz NOT NULL,
        answered_at timestamptz,
        ended_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_chat_calls_distinct_parties CHECK (caller_id <> callee_id),
        CONSTRAINT chk_chat_calls_status CHECK (
          status IN ('RINGING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'MISSED', 'ENDED')
        )
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_chat_calls_one_active_per_conversation
      ON chat_calls (conversation_id)
      WHERE status IN ('RINGING', 'ACCEPTED')
    `);
    await queryRunner.query(`
      CREATE INDEX idx_chat_calls_caller_created
      ON chat_calls (caller_id, created_at DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX idx_chat_calls_callee_created
      ON chat_calls (callee_id, created_at DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS chat_calls');
  }
}
