import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface IdentityRealtimeAudience {
  userIds?: string[];
  roles?: string[];
}

/**
 * Best-effort publisher from Identity to the Gateway's authenticated internal event endpoint.
 * Business transactions remain authoritative; a Gateway outage must not roll back a committed API action.
 */
@Injectable()
export class IdentityRealtimePublisher {
  private readonly logger = new Logger(IdentityRealtimePublisher.name);

  constructor(private readonly config: ConfigService) {}

  async publish(
    eventType: string,
    data: Record<string, unknown>,
    audience: IdentityRealtimeAudience,
  ): Promise<void> {
    const token = this.config.get<string>('SERVICE_TOKEN_IDENTITY');
    if (!token || token.length < 32) {
      this.logger.warn(
        `Skipped realtime event ${eventType}: SERVICE_TOKEN_IDENTITY is not configured.`,
      );
      return;
    }

    const gatewayPort = Number(this.config.get<string>('GATEWAY_PORT') || 3000);
    const configuredUrl = this.config.get<string>(
      'GATEWAY_REALTIME_EVENTS_URL',
    );
    const endpoint = configuredUrl?.trim()
      ? configuredUrl.trim()
      : `http://127.0.0.1:${Number.isFinite(gatewayPort) && gatewayPort > 0 ? gatewayPort : 3000}/internal/v1/realtime/events`;

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-calling-service': 'identity',
          'x-service-token': token,
        },
        body: JSON.stringify({ type: eventType, data, audience }),
        signal: AbortSignal.timeout(1_500),
      });
      if (!response.ok) {
        this.logger.warn(
          `Gateway rejected realtime event ${eventType} (HTTP ${response.status}).`,
        );
      }
      await response.arrayBuffer().catch(() => undefined);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'unknown delivery error';
      this.logger.warn(
        `Realtime event ${eventType} was not delivered to Gateway: ${message}`,
      );
    }
  }

  publishToUser(
    eventType: string,
    userId: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    return this.publish(eventType, data, { userIds: [userId] });
  }

  publishToUsers(
    eventType: string,
    userIds: string[],
    data: Record<string, unknown>,
  ): Promise<void> {
    const uniqueIds = [
      ...new Set(
        userIds.filter((id) => typeof id === 'string' && id.length > 0),
      ),
    ];
    if (uniqueIds.length === 0) return Promise.resolve();
    return this.publish(eventType, data, { userIds: uniqueIds });
  }

  publishToRoles(
    eventType: string,
    roles: string[],
    data: Record<string, unknown>,
    userIds: string[] = [],
  ): Promise<void> {
    return this.publish(eventType, data, {
      roles: [...new Set(roles)],
      ...(userIds.length ? { userIds: [...new Set(userIds)] } : {}),
    });
  }
}
