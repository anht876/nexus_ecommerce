import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface IdentityChatProfile {
  id: string;
  fullName: string;
  status: string;
  roles: string[];
}

interface ApiEnvelope<T> {
  data?: T;
  error?: { code?: string; message?: string } | null;
}

@Injectable()
export class IdentityProfileClient {
  constructor(private readonly config: ConfigService) {}

  async getChatProfile(userId: string): Promise<IdentityChatProfile> {
    const gatewayBase = (
      this.config.get<string>('GATEWAY_INTERNAL_BASE_URL') ||
      `http://127.0.0.1:${this.config.get<string>('GATEWAY_PORT') || '3000'}`
    ).replace(/\/+$/, '');
    const token = this.config.get<string>('SERVICE_TOKEN_CHAT');
    if (!token || token.length < 32) {
      throw new ServiceUnavailableException({
        code: 'CHAT_SERVICE_AUTH_NOT_CONFIGURED',
        message: 'Configure SERVICE_TOKEN_CHAT before resolving participants.',
      });
    }
    let response: Response;
    try {
      response = await fetch(
        `${gatewayBase}/internal/v1/identity/internal/service-auth/users/${encodeURIComponent(userId)}/chat-profile`,
        {
          headers: {
            accept: 'application/json',
            'x-calling-service': 'chat',
            'x-service-token': token,
          },
          signal: AbortSignal.timeout(
            Number(
              this.config.get<string>('GATEWAY_INTERNAL_TIMEOUT_MS') || 4000,
            ),
          ),
        },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'IDENTITY_PROFILE_UNAVAILABLE',
        message:
          'Identity Service could not be reached to validate the chat participant.',
      });
    }
    const body = (await response
      .json()
      .catch(() => null)) as ApiEnvelope<IdentityChatProfile> | null;
    if (response.status === 404) {
      throw new NotFoundException({
        code: 'CHAT_PARTICIPANT_NOT_FOUND',
        message: 'The selected chat participant does not exist.',
      });
    }
    if (!response.ok || !body?.data) {
      throw new ServiceUnavailableException({
        code: 'IDENTITY_PROFILE_LOOKUP_FAILED',
        message: `Identity Service could not validate the chat participant (HTTP ${response.status}).`,
      });
    }
    return body.data;
  }
}
