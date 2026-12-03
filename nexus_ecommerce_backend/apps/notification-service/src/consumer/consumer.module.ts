import { Module } from '@nestjs/common';
import { RabbitMQModule } from '@nexus/rabbitmq';
import {
  NOTIFICATION_EVENT_HANDLERS,
  type NotificationEventHandler,
} from './event-handler.interface.js';
import { NotificationHandlerRegistry } from './handler-registry.js';
import { NotificationConsumerService } from './notification-consumer.service.js';
import { ProcessedMessagesRepository } from './processed-messages.repository.js';
import { PreferencesModule } from '../preferences/preferences.module.js';
import { UserRegisteredHandler } from '../preferences/user-registered.handler.js';
import { ACTIVE_RULE_HANDLERS } from '../rules/notification-rule-handler.js';
import { RulesModule } from '../rules/rules.module.js';

/**
 * Consumer framework wiring (NEB-71, first handler added in NEB-74).
 *
 * IMPORTANT: this NestJS build (12.1.3) does NOT implement `multi: true`
 * providers — the injector stores one wrapper per token (`collection.set`), so
 * a `multi` flag is silently ignored and the token resolves to a single
 * instance, not an array. Feeding that to NotificationHandlerRegistry (which
 * iterates its input) would throw. We therefore collect handlers explicitly:
 * NOTIFICATION_EVENT_HANDLERS is a factory that returns an ARRAY built from the
 * handler classes listed in `inject`.
 *
 * To register a new business handler (NEB-73, NEB-76, ...): make it a provider
 * reachable in this module (export it from its feature module and import that
 * module here), then add the class to the `inject` array below. Order does not
 * matter; NotificationHandlerRegistry rejects duplicate eventTypes at startup.
 *
 * UserRegisteredHandler (NEB-74) lives in PreferencesModule (imported below),
 * which exports it; injecting the class reuses that single instance and keeps
 * its PreferencesService dependency intact.
 *
 * NEB-73: the event-to-notification rule handlers are pre-built as an ARRAY
 * provider (ACTIVE_RULE_HANDLERS, one instance per active rule) exported by
 * RulesModule; the factory spreads it after the class-injected handlers.
 */
@Module({
  imports: [RabbitMQModule.forRoot(), PreferencesModule, RulesModule],
  providers: [
    ProcessedMessagesRepository,
    {
      provide: NOTIFICATION_EVENT_HANDLERS,
      useFactory: (
        userRegistered: NotificationEventHandler,
        ruleHandlers: NotificationEventHandler[],
      ) => [userRegistered, ...ruleHandlers],
      inject: [UserRegisteredHandler, ACTIVE_RULE_HANDLERS],
    },
    {
      provide: NotificationHandlerRegistry,
      useFactory: (handlers?: NotificationEventHandler[]) =>
        new NotificationHandlerRegistry(handlers ?? []),
      inject: [{ token: NOTIFICATION_EVENT_HANDLERS, optional: true }],
    },
    NotificationConsumerService,
  ],
  exports: [
    NotificationConsumerService,
    NotificationHandlerRegistry,
    ProcessedMessagesRepository,
  ],
})
export class NotificationConsumerModule {}
