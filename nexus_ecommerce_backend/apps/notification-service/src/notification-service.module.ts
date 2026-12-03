import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecurityModule } from './common/security.module.js';
import { NotificationServiceController } from './notification-service.controller.js';
import { NotificationServiceService } from './notification-service.service.js';
import { BrokerHealthModule } from './broker-health/broker-health.module.js';
import { BrokerRuntimeModule } from './broker-health/broker-runtime.module.js';
import { ChannelsModule } from './channels/channels.module.js';
import { NotificationConsumerModule } from './consumer/consumer.module.js';
import { DeviceTokensModule } from './device-tokens/device-tokens.module.js';
import { EmailWebhookModule } from './email-webhook/email-webhook.module.js';
import { EventLogModule } from './event-log/event-log.module.js';
import { HistoryModule } from './history/history.module.js';
import { OutboxModule } from './outbox/outbox.module.js';
import { PreferencesModule } from './preferences/preferences.module.js';
import { RetryModule } from './retry/retry.module.js';
import { RulesModule } from './rules/rules.module.js';
import { resolveNotificationDatabaseUrl } from './database/database-url.js';
import { NOTIFICATION_ENTITIES } from './database/entities/notification.entities.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: resolveNotificationDatabaseUrl({
          NOTIFICATION_DATABASE_URL: config.get<string>(
            'NOTIFICATION_DATABASE_URL',
          ),
          COMMERCE_DATABASE_URL: config.get<string>('COMMERCE_DATABASE_URL'),
        }),
        entities: [...NOTIFICATION_ENTITIES],
        synchronize: false,
        logging: config.get<string>('DB_LOGGING') === 'true',
        retryAttempts: 5,
        retryDelay: 3000,
      }),
    }),
    NotificationConsumerModule,
    SecurityModule,
    EventLogModule,
    PreferencesModule,
    DeviceTokensModule,
    ChannelsModule,
    EmailWebhookModule,
    RulesModule,
    HistoryModule,
    // NEB-77: runtime gate + metrics, outbox and its relay, broker health
    // monitoring/recovery, and the notification retry scheduler. Order matters
    // for bootstrap: the consumers start before the health monitor restores the
    // persisted broker state, and the outbox relay exists before the health
    // service records its first event.
    BrokerRuntimeModule,
    OutboxModule,
    RetryModule,
    BrokerHealthModule,
  ],
  controllers: [NotificationServiceController],
  providers: [NotificationServiceService],
})
export class NotificationServiceModule {}
