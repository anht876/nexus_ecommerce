import { Module } from '@nestjs/common';
import { ContactsModule } from '../contacts/contacts.module.js';
import { PreferencesController } from './preferences.controller.js';
import { PreferencesService } from './preferences.service.js';
import { UserRegisteredHandler } from './user-registered.handler.js';

/**
 * Notification preferences module (NEB-74).
 *
 * PreferencesService reads/writes through the DataSource provided by the root
 * TypeORM module. UserRegisteredHandler is a NotificationEventHandler: it is
 * registered with the NOTIFICATION_EVENT_HANDLERS multi-provider inside
 * NotificationConsumerModule (which imports this module), so the business
 * consumer dispatches UserRegistered to it. Guards come from the global
 * SecurityModule. ContactsModule is imported because the handler also stores
 * the user's contact email (NEB-75).
 */
@Module({
  imports: [ContactsModule],
  controllers: [PreferencesController],
  providers: [PreferencesService, UserRegisteredHandler],
  exports: [PreferencesService, UserRegisteredHandler],
})
export class PreferencesModule {}
