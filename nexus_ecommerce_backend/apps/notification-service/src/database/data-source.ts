import { DataSource } from 'typeorm';
import { resolveNotificationDatabaseUrl } from './database-url.js';
import { NOTIFICATION_ENTITIES } from './entities/notification.entities.js';
import { AddDeviceTokensAndPushResults1793836800000 } from './migrations/1793836800000-AddDeviceTokensAndPushResults.js';
import { AddEmailDelivery1793923200000 } from './migrations/1793923200000-AddEmailDelivery.js';
import { AddEventLogs1793664000000 } from './migrations/1793664000000-AddEventLogs.js';
import { AddNotificationRulesAndHistory1794009600000 } from './migrations/1794009600000-AddNotificationRulesAndHistory.js';
import { AddNotificationOutboxAndBrokerHealthState1794096000000 } from './migrations/1794096000000-AddNotificationOutboxAndBrokerHealthState.js';
import { InitNotificationSchema1793577600000 } from './migrations/1793577600000-InitNotificationSchema.js';

/** Migrations are listed explicitly so the compiled runner needs no globs. */
export const NOTIFICATION_MIGRATIONS = [
  InitNotificationSchema1793577600000,
  AddEventLogs1793664000000,
  AddDeviceTokensAndPushResults1793836800000,
  AddEmailDelivery1793923200000,
  AddNotificationRulesAndHistory1794009600000,
  AddNotificationOutboxAndBrokerHealthState1794096000000,
];

/**
 * Creates the TypeORM DataSource used by the migration runner (and by
 * integration tests). The NestJS application wires its own DataSource via
 * TypeOrmModule.forRootAsync; synchronize is always false.
 */
export function createNotificationDataSource(
  url: string = resolveNotificationDatabaseUrl(process.env),
): DataSource {
  return new DataSource({
    type: 'postgres',
    url,
    entities: NOTIFICATION_ENTITIES,
    migrations: NOTIFICATION_MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
  });
}
