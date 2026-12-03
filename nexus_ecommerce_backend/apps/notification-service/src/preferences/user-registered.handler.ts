import { Injectable, Logger } from '@nestjs/common';
import { EVENT_NAMES } from '@nexus/event-bus';
import { UserRegisteredPayloadV1Schema } from '@nexus/event-bus';
import { NotificationPermanentError } from '../consumer/error-classifier.js';
import type {
  NotificationEventContext,
  NotificationEventHandler,
} from '../consumer/event-handler.interface.js';
import { UserContactsService } from '../contacts/user-contacts.service.js';
import { PreferencesService } from './preferences.service.js';

/**
 * Seeds default notification preferences when a new user registers (NEB-74)
 * and stores the user's contact email for the email channel (NEB-75).
 *
 * - Runs inside the consumer's claim transaction: the preference inserts,
 *   the user_contacts upsert and the processed_messages row commit
 *   atomically, and redelivery is deduped by eventId before this handler
 *   runs.
 * - ensureDefaults uses ON CONFLICT DO NOTHING, so even a replay with a NEW
 *   eventId (producer-side retry) can never flip a preference the user has
 *   already disabled back to enabled; the contact upsert is idempotent too.
 * - The envelope is already registry-validated; the defensive parse below
 *   turns a contract-impossible payload into a permanent error (DLQ) instead
 *   of an endless retry loop.
 */
@Injectable()
export class UserRegisteredHandler implements NotificationEventHandler {
  readonly eventType: string = EVENT_NAMES.USER_REGISTERED;
  private readonly logger = new Logger(UserRegisteredHandler.name);

  constructor(
    private readonly preferences: PreferencesService,
    private readonly contacts: UserContactsService,
  ) {}

  async handle(context: NotificationEventContext): Promise<void> {
    const parsed = UserRegisteredPayloadV1Schema.safeParse(
      context.envelope.payload,
    );
    if (!parsed.success) {
      throw new NotificationPermanentError(
        `UserRegistered payload failed contract validation for eventId=${context.envelope.eventId}`,
      );
    }
    const { inserted } = await this.preferences.ensureDefaults(
      parsed.data.userId,
      context.manager,
    );
    // NEB-75: email adapter recipients come from user_contacts. The raw
    // email is never logged (PII); the upsert runs in the same transaction.
    await this.contacts.upsert(
      parsed.data.userId,
      parsed.data.email,
      context.manager,
    );
    // userId is an opaque UUID, not sensitive; no payload fields are logged.
    this.logger.debug(
      `Default preferences seeded: userId=${parsed.data.userId} inserted=${inserted}`,
    );
  }
}
