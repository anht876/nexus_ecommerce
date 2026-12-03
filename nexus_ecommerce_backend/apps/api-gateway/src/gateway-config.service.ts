import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { GatewayServiceName } from './gateway.types.js';

const SERVICE_ENV_PREFIX: Record<GatewayServiceName, string> = {
  identity: 'IDENTITY',
  catalog: 'CATALOG',
  commerce: 'COMMERCE',
  auction: 'AUCTION',
  fulfillment: 'FULFILLMENT',
  notification: 'NOTIFICATION',
  reporting: 'REPORTING',
  chat: 'CHAT',
};

const DEFAULT_PORTS: Record<GatewayServiceName, number> = {
  identity: 3101,
  catalog: 3103,
  commerce: 3102,
  auction: 3104,
  fulfillment: 3105,
  notification: 3106,
  reporting: 3107,
  chat: 3108,
};

@Injectable()
export class GatewayConfigService {
  constructor(private readonly config: ConfigService) {}

  getPort(service: GatewayServiceName): number {
    const prefix = SERVICE_ENV_PREFIX[service];
    return Number(
      this.config.get<string>(`${prefix}_PORT`) || DEFAULT_PORTS[service],
    );
  }

  getBaseUrl(service: GatewayServiceName): string {
    const prefix = SERVICE_ENV_PREFIX[service];
    const configured = this.config.get<string>(`${prefix}_BASE_URL`);
    const defaultUrl = `http://127.0.0.1:${this.getPort(service)}`;
    const value = (configured || defaultUrl).trim().replace(/\/+$/, '');
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error(`${prefix}_BASE_URL must be an absolute HTTP(S) URL.`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error(`${prefix}_BASE_URL must use HTTP or HTTPS.`);
    }
    return value;
  }

  getUpstreamPrefix(service: GatewayServiceName): string {
    if (service === 'identity') return '/api/v1';
    const envKey = `${SERVICE_ENV_PREFIX[service]}_UPSTREAM_PREFIX`;
    const configured = this.config.get<string>(envKey);
    // Catalog, Fulfillment and Chat call app.setGlobalPrefix('api/v1'). Treat
    // unset/blank values as that required prefix so Gateway cannot forward
    // business requests to an upstream path that does not exist.
    const usesApiV1Prefix =
      service === 'catalog' || service === 'fulfillment' || service === 'chat';
    const defaultValue = usesApiV1Prefix ? '/api/v1' : '';
    const value = (configured ?? defaultValue).trim();
    if (!value || value === '/') return usesApiV1Prefix ? '/api/v1' : '';
    return `/${value.replace(/^\/+|\/+$/g, '')}`;
  }

  getGatewayInternalSecret(): string | undefined {
    return this.config.get<string>('GATEWAY_INTERNAL_SECRET');
  }

  getServiceToServiceToken(caller: GatewayServiceName): string | undefined {
    return this.config.get<string>(`SERVICE_TOKEN_${caller.toUpperCase()}`);
  }

  getTimeoutMs(): number {
    const value = Number(
      this.config.get<string>('GATEWAY_UPSTREAM_TIMEOUT_MS') || 10000,
    );
    return Number.isFinite(value) && value >= 250 && value <= 120000
      ? value
      : 10000;
  }

  getMaxBodyBytes(): number {
    const value = Number(
      this.config.get<string>('GATEWAY_MAX_BODY_BYTES') || 10485760,
    );
    return Number.isFinite(value) && value >= 1024 && value <= 104857600
      ? value
      : 10485760;
  }
}
