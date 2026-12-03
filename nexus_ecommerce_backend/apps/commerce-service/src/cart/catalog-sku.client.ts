import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';

export interface CatalogSkuSnapshot {
  skuId: string;
  status: 'ACTIVE';
  unitPriceAmount: string;
  currencyCode: 'VND';
  productSnapshot: Record<string, unknown>;
  availableStock?: number;
}

interface CatalogSkuResponse {
  data?: {
    skuId?: unknown;
    status?: unknown;
    unitPriceAmount?: unknown;
    currencyCode?: unknown;
    productSnapshot?: unknown;
    availableStock?: unknown;
  };
}

interface SellerProfileResponse {
  data?: {
    sellerName?: unknown;
    shopName?: unknown;
  };
}

@Injectable()
export class CatalogSkuClient {
  private readonly baseUrl: string;
  private readonly gatewayBaseUrl: string;
  private readonly timeoutMs: number;
  private readonly serviceToken?: string;

  constructor(config: ConfigService) {
    this.baseUrl = (
      config.get<string>('CATALOG_API_URL') ?? 'http://catalog-service:3000'
    ).replace(/\/+$/, '');
    this.gatewayBaseUrl = (
      config.get<string>('GATEWAY_BASE_URL') ??
      config.get<string>('API_GATEWAY_URL') ??
      'http://127.0.0.1:3000'
    ).replace(/\/+$/, '');
    this.timeoutMs = Number(
      config.get<string>('CATALOG_API_TIMEOUT_MS') ?? 3000,
    );
    this.serviceToken =
      config.get<string>('SERVICE_TOKEN_COMMERCE')?.trim() || undefined;
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 1) {
      throw new Error('CATALOG_API_TIMEOUT_MS must be a positive integer.');
    }
  }

  async getActiveSku(skuId: string): Promise<CatalogSkuSnapshot> {
    let response: Response;
    try {
      response = await fetch(
        `${this.baseUrl}/internal/skus/${encodeURIComponent(skuId)}`,
        {
          ...(this.serviceToken
            ? { headers: { 'X-Service-Token': this.serviceToken } }
            : {}),
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'CATALOG_UNAVAILABLE',
        message: 'Catalog could not be reached to validate the SKU.',
      });
    }

    if (response.status === 404) {
      throw new NotFoundException({
        code: 'SKU_NOT_FOUND',
        message: 'The requested SKU does not exist in Catalog.',
      });
    }
    if (!response.ok) {
      throw new ServiceUnavailableException({
        code: 'CATALOG_UNAVAILABLE',
        message: `Catalog SKU validation failed with HTTP ${response.status}.`,
      });
    }

    let result: CatalogSkuResponse;
    try {
      result = (await response.json()) as CatalogSkuResponse;
    } catch {
      throw new BadGatewayException({
        code: 'CATALOG_RESPONSE_INVALID',
        message: 'Catalog returned invalid JSON while validating the SKU.',
      });
    }

    const sku = result.data;
    if (
      !sku ||
      sku.skuId !== skuId ||
      (sku.status !== 'ACTIVE' && sku.status !== 'INACTIVE') ||
      typeof sku.unitPriceAmount !== 'string' ||
      !/^(0|[1-9]\d*)$/.test(sku.unitPriceAmount) ||
      BigInt(sku.unitPriceAmount) > 9223372036854775807n ||
      sku.currencyCode !== 'VND' ||
      !sku.productSnapshot ||
      typeof sku.productSnapshot !== 'object' ||
      Array.isArray(sku.productSnapshot)
    ) {
      throw new BadGatewayException({
        code: 'CATALOG_RESPONSE_INVALID',
        message:
          'Catalog returned a SKU response that does not match the Commerce contract.',
      });
    }
    if (
      sku.availableStock !== undefined &&
      (typeof sku.availableStock !== 'number' ||
        !Number.isSafeInteger(sku.availableStock) ||
        sku.availableStock < 0)
    ) {
      throw new BadGatewayException({
        code: 'CATALOG_RESPONSE_INVALID',
        message: 'Catalog returned an invalid availableStock value.',
      });
    }
    if (sku.status !== 'ACTIVE') {
      throw new BadRequestException({
        code: 'SKU_NOT_ACTIVE',
        message: 'Inactive SKUs cannot be added to or updated in a cart.',
      });
    }

    const productSnapshot = sku.productSnapshot as Record<string, unknown>;
    const sellerId =
      typeof productSnapshot.shopId === 'string'
        ? productSnapshot.shopId.trim()
        : '';
    if (isUUID(sellerId, '4')) {
      try {
        const seller = await this.getSellerProfile(sellerId);
        if (seller.sellerName || seller.shopName) {
          productSnapshot.sellerName = seller.sellerName || seller.shopName;
          if (seller.shopName) productSnapshot.shopName = seller.shopName;
        }
      } catch {
        // Seller display data is optional; SKU validation must remain available.
      }
    }

    return {
      skuId,
      status: 'ACTIVE',
      unitPriceAmount: sku.unitPriceAmount,
      currencyCode: 'VND',
      productSnapshot,
      ...(typeof sku.availableStock === 'number'
        ? { availableStock: sku.availableStock }
        : {}),
    };
  }

  private async getSellerProfile(sellerId: string) {
    const response = await fetch(
      `${this.gatewayBaseUrl}/internal/v1/identity/internal/service-auth/users/${encodeURIComponent(sellerId)}/seller-profile`,
      {
        headers: {
          'x-calling-service': 'commerce',
          'x-service-token': this.serviceToken ?? '',
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      },
    );
    if (!response.ok) return { sellerName: '', shopName: '' };
    const result = (await response.json()) as SellerProfileResponse;
    const data = result.data;
    return {
      sellerName: typeof data?.sellerName === 'string' ? data.sellerName : '',
      shopName: typeof data?.shopName === 'string' ? data.shopName : '',
    };
  }
}
