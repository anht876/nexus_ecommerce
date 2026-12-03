import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class CatalogFulfillmentConfigService {
  constructor(private readonly config: ConfigService) {}

  get baseUrl(): string {
    return (
      this.config.get<string>('FULFILLMENT_API_URL') ??
      'http://fulfillment-service:3000'
    ).replace(/\/+$/, '');
  }

  get timeoutMs(): number {
    return Number(
      this.config.get<string>('FULFILLMENT_API_TIMEOUT_MS') ?? 3000,
    );
  }

  get token(): string | undefined {
    return (
      this.config.get<string>('FULFILLMENT_API_TOKEN')?.trim() || undefined
    );
  }
}
