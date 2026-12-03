import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

/**
 * Contact book of the notification service (NEB-75): user_id -> email.
 *
 * Seeded from UserRegistered (the payload carries the email) inside the
 * consumer's claim transaction, so the contact exists before any
 * notification for that user can be dispatched. The email adapter resolves
 * recipients through findEmailByUserId.
 *
 * KNOWN LIMITATION (accepted for NEB-75): UserUpdated is still a stub event
 * and identity-service is not modified in this ticket, so an email change
 * does not propagate — the stored contact email can become stale. When
 * UserUpdated gets a real payload, a handler must upsert here the same way.
 */
@Injectable()
export class UserContactsService {
  // DataSource must be a value import: emitDecoratorMetadata needs the
  // runtime class for NestJS constructor injection.
  constructor(private readonly db: DataSource) {}

  /**
   * Idempotent upsert (ON CONFLICT DO UPDATE): safe for event redelivery and
   * for a future UserUpdated handler refreshing a changed address.
   */
  async upsert(
    userId: string,
    email: string,
    manager?: EntityManager,
  ): Promise<void> {
    const runner = manager ?? this.db.manager;
    await runner.query(
      `INSERT INTO user_contacts (user_id, email)
       VALUES ($1, $2)
       ON CONFLICT ON CONSTRAINT uq_user_contacts_user
       DO UPDATE SET email = EXCLUDED.email, updated_at = now()`,
      [userId, email],
    );
  }

  /** The stored contact email of a user, or null when unknown. */
  async findEmailByUserId(userId: string): Promise<string | null> {
    const rows = (await this.db.query(
      `SELECT email FROM user_contacts WHERE user_id = $1`,
      [userId],
    )) as Array<{ email: string }>;
    return rows[0]?.email ?? null;
  }
}
