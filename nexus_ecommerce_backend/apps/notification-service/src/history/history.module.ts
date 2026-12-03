import { Module } from '@nestjs/common';
import { NotificationHistoryController } from './notification-history.controller.js';
import { NotificationHistoryService } from './notification-history.service.js';

/**
 * Notification history (NEB-73): user-facing list, unread count and
 * mark-as-read endpoints over the notifications table. Guards come from the
 * global SecurityModule; the DataSource from the root TypeORM module.
 */
@Module({
  controllers: [NotificationHistoryController],
  providers: [NotificationHistoryService],
  exports: [NotificationHistoryService],
})
export class HistoryModule {}
