import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

@Injectable()
export class ChatRealtimePublisher {
  private readonly logger = new Logger(ChatRealtimePublisher.name);

  constructor(private readonly config: ConfigService) {}

  async getPresence(userId: string): Promise<{
    online: boolean;
    lastActiveAt: string | null;
  } | null> {
    const token = this.config.get<string>('SERVICE_TOKEN_CHAT');
    const baseUrl = (
      this.config.get<string>('GATEWAY_INTERNAL_BASE_URL') ||
      `http://127.0.0.1:${this.config.get<string>('GATEWAY_PORT') || '3000'}`
    ).replace(/\/+$/, '');
    if (!token || token.length < 32) return null;
    try {
      const response = await fetch(
        `${baseUrl}/internal/v1/realtime/presence/${encodeURIComponent(userId)}`,
        {
          method: 'GET',
          headers: {
            accept: 'application/json',
            'x-calling-service': 'chat',
            'x-service-token': token,
          },
          signal: AbortSignal.timeout(
            Number(
              this.config.get<string>('GATEWAY_INTERNAL_TIMEOUT_MS') || 2500,
            ),
          ),
        },
      );
      if (!response.ok) return null;
      const body = (await response.json().catch(() => null)) as {
        online?: unknown;
        lastActiveAt?: unknown;
      } | null;
      if (!body || typeof body.online !== 'boolean') return null;
      return {
        online: body.online,
        lastActiveAt:
          typeof body.lastActiveAt === 'string' &&
          !Number.isNaN(Date.parse(body.lastActiveAt))
            ? new Date(body.lastActiveAt).toISOString()
            : null,
      };
    } catch (error) {
      this.logger.debug(
        `Presence lookup failed for ${userId}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return null;
    }
  }

  async publish(
    type: string,
    data: Record<string, unknown>,
    userIds: string[],
  ): Promise<void> {
    const token = this.config.get<string>('SERVICE_TOKEN_CHAT');
    const baseUrl = (
      this.config.get<string>('GATEWAY_INTERNAL_BASE_URL') ||
      `http://127.0.0.1:${this.config.get<string>('GATEWAY_PORT') || '3000'}`
    ).replace(/\/+$/, '');
    if (!token || token.length < 32) {
      this.logger.warn(
        'Realtime event skipped: SERVICE_TOKEN_CHAT is not configured.',
      );
      return;
    }
    try {
      const response = await fetch(`${baseUrl}/internal/v1/realtime/events`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-calling-service': 'chat',
          'x-service-token': token,
        },
        body: JSON.stringify({
          eventId: randomUUID(),
          type,
          occurredAt: new Date().toISOString(),
          data,
          audience: { userIds: [...new Set(userIds)] },
        }),
        signal: AbortSignal.timeout(
          Number(
            this.config.get<string>('GATEWAY_INTERNAL_TIMEOUT_MS') || 2500,
          ),
        ),
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const envelope =
          body && typeof body === 'object' && !Array.isArray(body)
            ? (body as Record<string, unknown>)
            : null;
        const error =
          envelope?.error &&
          typeof envelope.error === 'object' &&
          !Array.isArray(envelope.error)
            ? (envelope.error as Record<string, unknown>)
            : null;
        const meta =
          envelope?.meta &&
          typeof envelope.meta === 'object' &&
          !Array.isArray(envelope.meta)
            ? (envelope.meta as Record<string, unknown>)
            : null;
        const code =
          typeof error?.code === 'string' && /^[A-Z_]{1,80}$/.test(error.code)
            ? ` code=${error.code}`
            : '';
        const requestId =
          typeof meta?.requestId === 'string' &&
          /^[A-Za-z0-9._:-]{1,128}$/.test(meta.requestId)
            ? ` gatewayRequestId=${meta.requestId}`
            : '';
        this.logger.warn(
          `Gateway rejected realtime event ${type} (HTTP ${response.status}${code}${requestId}).`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Realtime event ${type} could not be delivered: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}
