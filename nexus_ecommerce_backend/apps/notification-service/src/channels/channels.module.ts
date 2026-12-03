import { Module } from '@nestjs/common';
import { ContactsModule } from '../contacts/contacts.module.js';
import { DeviceTokensModule } from '../device-tokens/device-tokens.module.js';
import { PreferencesModule } from '../preferences/preferences.module.js';
import {
  CHANNEL_ADAPTERS,
  ChannelAdapterRegistry,
} from './channel-registry.js';
import type { ChannelAdapter } from './channel-adapter.interface.js';
import { NotificationDispatchService } from './dispatch.service.js';
import { ChannelRoutingService } from './routing.service.js';
import { EMAIL_CLIENT, SendgridEmailClient } from './email/email-client.js';
import { EmailChannelAdapter } from './email/email-adapter.js';
import { EmailTemplateService } from './email/email-template.service.js';
import { FCM_CLIENT, FirebaseAdminFcmClient } from './push/fcm-client.js';
import { PushChannelAdapter } from './push/push-adapter.js';

/**
 * Channel routing + adapters (NEB-76, EMAIL added by NEB-75).
 *
 * IMPORTANT: like the consumer wiring, this NestJS build ignores `multi:
 * true` providers, so adapters are collected through the CHANNEL_ADAPTERS
 * factory below. Adding a channel means providing a ChannelAdapter and
 * appending it to the `inject` array — routing, dispatch and the registry
 * core need no changes.
 */
@Module({
  imports: [PreferencesModule, DeviceTokensModule, ContactsModule],
  providers: [
    ChannelRoutingService,
    { provide: FCM_CLIENT, useClass: FirebaseAdminFcmClient },
    PushChannelAdapter,
    { provide: EMAIL_CLIENT, useClass: SendgridEmailClient },
    EmailTemplateService,
    EmailChannelAdapter,
    {
      provide: CHANNEL_ADAPTERS,
      useFactory: (...adapters: ChannelAdapter[]) => adapters,
      inject: [PushChannelAdapter, EmailChannelAdapter],
    },
    {
      provide: ChannelAdapterRegistry,
      useFactory: (adapters?: ChannelAdapter[]) =>
        new ChannelAdapterRegistry(adapters ?? []),
      inject: [{ token: CHANNEL_ADAPTERS, optional: true }],
    },
    NotificationDispatchService,
  ],
  exports: [
    ChannelRoutingService,
    NotificationDispatchService,
    ChannelAdapterRegistry,
  ],
})
export class ChannelsModule {}
