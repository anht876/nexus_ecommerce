import { Module } from '@nestjs/common';
import { ChannelsModule } from '../channels/channels.module.js';
import { NotificationDispatchService } from '../channels/dispatch.service.js';
import type { NotificationEventHandler } from '../consumer/event-handler.interface.js';
import {
  ACTIVE_RULE_HANDLERS,
  NotificationRuleHandler,
} from './notification-rule-handler.js';
import { ACTIVE_NOTIFICATION_RULES } from './notification-rules.js';
import { NotificationRulesService } from './notification-rules.service.js';

/**
 * Event-to-notification rules (NEB-73).
 *
 * ACTIVE_RULE_HANDLERS is built once at startup: one NotificationRuleHandler
 * instance per ACTIVE rule (this NestJS build ignores `multi: true`, so the
 * consumer module injects the array token — same collection pattern as
 * NOTIFICATION_EVENT_HANDLERS and CHANNEL_ADAPTERS). NEEDS CONFIRMATION rules
 * intentionally get no handler: their messages are dead-lettered by the
 * consumer and preserved for replay until the payload contract is approved.
 *
 * ChannelsModule provides both engine dependencies: ChannelRoutingService
 * (per-user channel decision) and NotificationDispatchService (post-commit
 * delivery).
 */
@Module({
  imports: [ChannelsModule],
  providers: [
    NotificationRulesService,
    {
      provide: ACTIVE_RULE_HANDLERS,
      useFactory: (
        rules: NotificationRulesService,
        dispatch: NotificationDispatchService,
      ): NotificationEventHandler[] =>
        ACTIVE_NOTIFICATION_RULES.map(
          (rule) => new NotificationRuleHandler(rule, rules, dispatch),
        ),
      inject: [NotificationRulesService, NotificationDispatchService],
    },
  ],
  exports: [NotificationRulesService, ACTIVE_RULE_HANDLERS],
})
export class RulesModule {}
