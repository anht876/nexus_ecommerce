import { Module } from '@nestjs/common';
import { BrokerRuntimeModule } from '../broker-health/broker-runtime.module.js';
import { ChannelsModule } from '../channels/channels.module.js';
import { NotificationRetryScheduler } from './notification-retry.scheduler.js';
import { NotificationRetryService } from './notification-retry.service.js';

/**
 * Notification retry scheduling (NEB-77).
 *
 * Imports BrokerRuntimeModule for the metrics counters ONLY. It deliberately does
 * not inject the availability gate: email/push retries do not need RabbitMQ and
 * must keep running during a broker outage.
 */
@Module({
  imports: [ChannelsModule, BrokerRuntimeModule],
  providers: [NotificationRetryService, NotificationRetryScheduler],
  exports: [NotificationRetryService, NotificationRetryScheduler],
})
export class RetryModule {}
