import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { CatalogFulfillmentConfigService } from '../common/catalog-fulfillment-config.service.js';

export type InventoryState =
  'CHUA_NHAP_KHO' | 'HET_HANG' | 'DANG_CON_HANG' | 'KHONG_XAC_DINH';

export interface SkuInventorySummary {
  total_qty: string | null;
  available_qty: string | null;
  reserved_qty: string | null;
  unavailable_qty: string | null;
  inventory_state: InventoryState;
}

interface InventoryBalanceResponse {
  sku_id?: unknown;
  total_qty?: unknown;
  available_qty?: unknown;
  reserved_qty?: unknown;
  unavailable_qty?: unknown;
}

@Injectable()
export class FulfillmentInventoryClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly config: CatalogFulfillmentConfigService) {
    this.baseUrl = config.baseUrl;
    this.timeoutMs = config.timeoutMs;
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 1) {
      throw new Error('FULFILLMENT_API_TIMEOUT_MS must be a positive integer.');
    }
  }

  async getSkuSummaries(
    skuIds: string[],
  ): Promise<Map<string, SkuInventorySummary>> {
    const summaries = new Map<string, SkuInventorySummary>();
    if (skuIds.length === 0) return summaries;

    const token = this.config.token;
    if (!token) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_AUTH_NOT_CONFIGURED',
        message: 'Inventory service authentication is not configured.',
      });
    }

    const params = new URLSearchParams({ skuIds: skuIds.join(',') });
    let response: Response;
    try {
      response = await fetch(
        `${this.baseUrl}/internal/inventory/balances?${params.toString()}`,
        {
          headers: {
            authorization: `Bearer ${token}`,
            'x-service-token': token,
            'x-calling-service': 'catalog',
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: 'Inventory service is temporarily unavailable.',
      });
    }

    if (!response.ok) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: `Inventory service failed with HTTP ${response.status}.`,
      });
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_RESPONSE_INVALID',
        message: 'Inventory service returned invalid data.',
      });
    }

    const root = this.asRecord(body);
    const rows = root.data;
    if (!Array.isArray(rows)) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_RESPONSE_INVALID',
        message: 'Inventory service returned invalid balance data.',
      });
    }

    const grouped = new Map<string, InventoryBalanceResponse[]>();
    for (const row of rows) {
      const value = this.asRecord(row) as InventoryBalanceResponse;
      if (typeof value.sku_id !== 'string') continue;
      const current = grouped.get(value.sku_id) ?? [];
      current.push(value);
      grouped.set(value.sku_id, current);
    }

    for (const skuId of skuIds) {
      summaries.set(skuId, this.summarize(grouped.get(skuId) ?? []));
    }
    return summaries;
  }

  private summarize(rows: InventoryBalanceResponse[]): SkuInventorySummary {
    if (rows.length === 0) {
      return {
        total_qty: '0',
        available_qty: '0',
        reserved_qty: '0',
        unavailable_qty: '0',
        inventory_state: 'CHUA_NHAP_KHO',
      };
    }

    const total = rows.reduce(
      (sum, row) => sum + this.toBigInt(row.total_qty),
      0n,
    );
    const available = rows.reduce(
      (sum, row) => sum + this.toBigInt(row.available_qty),
      0n,
    );
    const reserved = rows.reduce(
      (sum, row) => sum + this.toBigInt(row.reserved_qty),
      0n,
    );
    const unavailable = rows.reduce(
      (sum, row) => sum + this.toBigInt(row.unavailable_qty),
      0n,
    );

    return {
      total_qty: total.toString(),
      available_qty: available.toString(),
      reserved_qty: reserved.toString(),
      unavailable_qty: unavailable.toString(),
      inventory_state: available > 0n ? 'DANG_CON_HANG' : 'HET_HANG',
    };
  }

  private toBigInt(value: unknown): bigint {
    try {
      if (typeof value === 'bigint') return value;
      if (typeof value === 'number' && Number.isSafeInteger(value)) {
        return BigInt(value);
      }
      if (typeof value === 'string' && /^\d+$/.test(value)) {
        return BigInt(value);
      }
    } catch {
      // Fall through to a service error below.
    }
    throw new ServiceUnavailableException({
      code: 'FULFILLMENT_RESPONSE_INVALID',
      message: 'Inventory service returned an invalid quantity.',
    });
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  }
}
