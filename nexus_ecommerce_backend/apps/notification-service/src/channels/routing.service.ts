import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  EVENT_TO_NOTIFICATION_TYPE,
  NOTIFICATION_CHANNELS,
  type NotificationChannel,
  type NotificationType,
} from '../preferences/preference.constants.js';
import { PreferencesService } from '../preferences/preferences.service.js';

/**
 * Notification channel routing (NEB-76).
 *
 * Selects the channels a notification for (eventType, user) may be delivered
 * on, from exactly the inputs the ticket lists:
 * 1. event type -> stable notification type (EVENT_TO_NOTIFICATION_TYPE, the
 *    NEB-74 contract);
 * 2. per-channel go/no-go via PreferencesService.canSend — the single policy
 *    point that already applies, in order: the operational channel switches
 *    (EMAIL_NOTIFICATION_ENABLED / PUSH_NOTIFICATION_ENABLED), the mandatory
 *    transactional rule (ORDER/PAYMENT always delivered while
 *    TRANSACTIONAL_NOTIFICATION_MANDATORY=true, even if the user opted out),
 *    and the user's stored preference (default enabled).
 *
 * Events without a notification-type mapping (log-only events, SYSTEM
 * operational alerts, unknown types) route to ZERO channels. SMS does not
 * exist in the MVP channel set (NEB-74 constants).
 *
 * Routing is business-only: it does NOT check adapter presence. Dispatch
 * records a permanent CHANNEL_ADAPTER_NOT_REGISTERED failure for channels
 * whose adapter is not deployed yet (EMAIL until NEB-75); callers that want
 * to avoid creating such notifications can consult
 * ChannelAdapterRegistry.has(channel).
 */
@Injectable()
export class ChannelRoutingService {
  constructor(private readonly preferences: PreferencesService) {}

  /** The stable notification type an event maps to, if any. */
  notificationTypeFor(eventType: string): NotificationType | undefined {
    return EVENT_TO_NOTIFICATION_TYPE[eventType];
  }

  /** Channels this event may be delivered to this user on (possibly empty). */
  async routeChannels(
    query: { userId: string; eventType: string },
    manager?: EntityManager,
  ): Promise<NotificationChannel[]> {
    const type = this.notificationTypeFor(query.eventType);
    if (!type) return [];
    return this.routeForType({ userId: query.userId, type }, manager);
  }

  /** Same decision keyed directly by notification type (for NEB-73). */
  async routeForType(
    query: { userId: string; type: NotificationType },
    manager?: EntityManager,
  ): Promise<NotificationChannel[]> {
    const channels: NotificationChannel[] = [];
    for (const channel of NOTIFICATION_CHANNELS) {
      const allowed = await this.preferences.canSend(
        { userId: query.userId, type: query.type, channel },
        manager,
      );
      if (allowed) channels.push(channel);
    }
    return channels;
  }
}
