import { Logger } from '@nestjs/common';
import type { NotificationDispatchService } from '../channels/dispatch.service.js';
import type {
  NotificationEventContext,
  NotificationEventHandler,
} from '../consumer/event-handler.interface.js';
import type { NotificationRule } from './notification-rules.js';
import type { NotificationRulesService } from './notification-rules.service.js';

/** Injection token for the per-rule handler instances built by RulesModule. */
export const ACTIVE_RULE_HANDLERS = 'ACTIVE_RULE_HANDLERS';

/**
 * One handler per ACTIVE notification rule (NEB-73). Instantiated by the
 * RulesModule factory (not @Injectable): the class is shared by every rule,
 * the constructor argument selects which one.
 *
 * Transaction split:
 * - handle(): creates the notification rows inside the consumer's claim
 *   transaction (atomic with the processed_messages idempotency row) and
 *   registers a post-commit hook carrying the created ids.
 * - post-commit hook (run by the consumer only after commit and only for
 *   non-duplicate events): dispatches each created notification through its
 *   channel adapter. Dispatch failures are logged and swallowed — the event
 *   stays acked, the notification stays PENDING and the NEB-77 retry
 *   scheduler owns it. No network I/O happens inside the transaction.
 */
export class NotificationRuleHandler implements NotificationEventHandler {
  readonly eventType: string;
  private readonly logger: Logger;

  constructor(
    private readonly rule: NotificationRule,
    private readonly rules: NotificationRulesService,
    private readonly dispatch: NotificationDispatchService,
  ) {
    this.eventType = rule.eventType;
    this.logger = new Logger(`NotificationRuleHandler:${rule.eventType}`);
  }

  async handle(context: NotificationEventContext): Promise<void> {
    const result = await this.rules.apply(
      this.rule,
      context.envelope,
      context.manager,
    );
    if (result.created.length === 0) return;

    const ids = result.created.map((notification) => notification.id);
    context.postCommitHooks.push(async () => {
      for (const id of ids) {
        try {
          const outcome = await this.dispatch.dispatch(id);
          this.logger.log(
            `Dispatch finished: notificationId=${id} eventId=${context.envelope.eventId} status=${outcome.status}`,
          );
        } catch (error) {
          // Never fail a committed event: the row stays PENDING for NEB-77.
          this.logger.error(
            `Dispatch failed, notification stays PENDING: notificationId=${id} eventId=${context.envelope.eventId} error=${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    });
  }
}
