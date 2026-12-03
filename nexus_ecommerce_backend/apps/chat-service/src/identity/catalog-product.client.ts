import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface CatalogChatProduct {
  id: string;
  name: string;
  slug?: string | null;
  description?: string | null;
  brand?: string | null;
  status: string;
  seller_id: string | null;
  skus?: Array<{
    sku_code?: string;
    price?: number | string;
    is_active?: boolean;
  }>;
  images?: Array<{
    url?: string;
    is_primary?: boolean;
  }>;
}

interface ApiEnvelope<T> {
  data?: T;
}

@Injectable()
export class CatalogProductClient {
  constructor(private readonly config: ConfigService) {}

  async getActiveProduct(productId: string): Promise<CatalogChatProduct> {
    const baseUrl = (
      this.config.get<string>('CATALOG_BASE_URL') || 'http://127.0.0.1:3103'
    ).replace(/\/+$/, '');
    let response: Response;
    try {
      response = await fetch(
        `${baseUrl}/api/v1/products/${encodeURIComponent(productId)}`,
        {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(
            Number(this.config.get<string>('CHAT_CATALOG_TIMEOUT_MS') || 4000),
          ),
        },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'CATALOG_PRODUCT_LOOKUP_UNAVAILABLE',
        message:
          'Catalog Service is unavailable while validating the product chat.',
      });
    }
    const body = (await response
      .json()
      .catch(() => null)) as ApiEnvelope<CatalogChatProduct> | null;
    if (response.status === 404) {
      throw new NotFoundException({
        code: 'CHAT_PRODUCT_NOT_FOUND',
        message: 'The selected product does not exist.',
      });
    }
    if (!response.ok || !body?.data) {
      throw new ServiceUnavailableException({
        code: 'CATALOG_PRODUCT_LOOKUP_FAILED',
        message: `Catalog Service could not validate the selected product (HTTP ${response.status}).`,
      });
    }
    if (body.data.status !== 'ACTIVE' || !body.data.seller_id) {
      throw new BadRequestException({
        code: 'CHAT_PRODUCT_NOT_AVAILABLE',
        message:
          'Chat can only be started for an active product owned by a seller.',
      });
    }
    return body.data;
  }
}
