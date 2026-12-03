import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import type { QuerySellerInventoryDto } from './dto/query-seller-inventory.dto.js';
import type {
  SellerDashboardBalance,
  SellerDashboardSku,
} from './seller-dashboard.types.js';

@Injectable()
export class SellerDashboardService {
  private readonly catalogUrl: string;
  private readonly fulfillmentUrl: string;
  private readonly timeoutMs: number;

  constructor(
    private readonly db: DataSource,
    config: ConfigService,
  ) {
    this.catalogUrl = (
      config.get<string>('CATALOG_API_URL') ?? 'http://catalog-service:3000'
    ).replace(/\/+$/, '');
    this.fulfillmentUrl = (
      config.get<string>('FULFILLMENT_API_URL') ??
      'http://fulfillment-service:3000'
    ).replace(/\/+$/, '');
    this.timeoutMs = Number(
      config.get<string>('SELLER_DASHBOARD_API_TIMEOUT_MS') ?? 3000,
    );
  }

  async getSummary(sellerId: string) {
    const rows = await this.db.query(
      `SELECT COUNT(DISTINCT o.id)::int AS "totalOrders",
              COALESCE(SUM(oi.line_total_amount) FILTER (
                WHERE o.status IN ('PAID', 'PROCESSING', 'SHIPPED', 'COMPLETED',
                                   'PARTIALLY_REFUNDED', 'REFUNDED')
              ), 0)::text AS "totalSales",
              COALESCE(SUM(oi.line_total_amount) FILTER (
                WHERE o.status IN ('PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED')
              ), 0)::text AS "grossSellerSales",
              COALESCE(SUM(oi.line_total_amount) FILTER (
                WHERE o.status IN ('PARTIALLY_REFUNDED', 'REFUNDED')
              ), 0)::text AS "refundedAmount",
              COUNT(DISTINCT o.id) FILTER (
                WHERE o.status IN ('PAID', 'PROCESSING')
              )::int AS "pendingOrders",
              COUNT(DISTINCT o.id) FILTER (
                WHERE o.status = 'SHIPPED'
              )::int AS "shippingOrders"
       FROM commerce.orders o
       INNER JOIN commerce.order_items oi ON oi.order_id = o.id
       WHERE oi.seller_id = $1`,
      [sellerId],
    );
    const row = rows[0] ?? {};

    return {
      sellerId,
      currency: 'VND',
      summary: {
        totalSales: String(row.totalSales ?? '0'),
        totalOrders: Number(row.totalOrders ?? 0),
        pendingOrders: Number(row.pendingOrders ?? 0),
        shippingOrders: Number(row.shippingOrders ?? 0),
        refundedAmount: String(row.refundedAmount ?? '0'),
      },
    };
  }

  async getSales(sellerId: string, fromDate?: string, toDate?: string) {
    const conditions = ['oi.seller_id = $1'];
    const params: unknown[] = [sellerId];
    if (fromDate) {
      params.push(fromDate);
      conditions.push(`o.placed_at >= $${params.length}::date`);
    }
    if (toDate) {
      params.push(toDate);
      conditions.push(
        `o.placed_at < ($${params.length}::date + INTERVAL '1 day')`,
      );
    }

    const rows = await this.db.query(
      `SELECT o.placed_at::date::text AS "date",
              COALESCE(SUM(oi.line_total_amount) FILTER (
                WHERE o.status NOT IN ('CANCELLED', 'PENDING_PAYMENT')
              ), 0)::text AS "salesAmount",
              COUNT(DISTINCT o.id)::int AS "orderCount",
              COALESCE(SUM(oi.line_total_amount) FILTER (
                WHERE o.status IN ('PARTIALLY_REFUNDED', 'REFUNDED')
              ), 0)::text AS "refundedAmount"
       FROM commerce.orders o
       INNER JOIN commerce.order_items oi ON oi.order_id = o.id
       WHERE ${conditions.join(' AND ')}
       GROUP BY o.placed_at::date
       ORDER BY o.placed_at::date ASC`,
      params,
    );

    return { sellerId, timeSeries: rows };
  }

  async getOrdersMetrics(sellerId: string) {
    const rows = await this.db.query(
      `SELECT o.status,
              COUNT(DISTINCT o.id)::int AS count
       FROM commerce.orders o
       INNER JOIN commerce.order_items oi ON oi.order_id = o.id
       WHERE oi.seller_id = $1
       GROUP BY o.status`,
      [sellerId],
    );
    const statusBreakdown = Object.fromEntries(
      rows.map((row: { status: string; count: number }) => [
        row.status,
        Number(row.count),
      ]),
    );

    return {
      sellerId,
      metrics: {
        statusBreakdown,
        totalOrders: Object.values(statusBreakdown).reduce(
          (sum, count) => sum + count,
          0,
        ),
        successfulPayments: Number(statusBreakdown.PAID ?? 0),
        failedPayments: Number(statusBreakdown.FAILED ?? 0),
      },
    };
  }

  async getRecentOrders(sellerId: string) {
    const rows = await this.db.query(
      `SELECT o.order_number AS code,
              o.address_snapshot->>'recipientName' AS buyer,
              COALESCE(SUM(oi.line_total_amount), 0)::text AS amount,
              o.status,
              o.placed_at AS "placedAt"
       FROM commerce.orders o
       INNER JOIN commerce.order_items oi ON oi.order_id = o.id
       WHERE oi.seller_id = $1
       GROUP BY o.id
       ORDER BY o.placed_at DESC
       LIMIT 10`,
      [sellerId],
    );

    return {
      sellerId,
      recentOrders: rows.map((row: Record<string, unknown>) => ({
        code: row.code,
        buyer: row.buyer ?? 'Khách hàng',
        amount: String(row.amount ?? '0'),
        status: row.status,
        placedAt: row.placedAt,
      })),
    };
  }

  async getTopProducts(sellerId: string) {
    const [sales, balances] = await Promise.all([
      this.db.query(
        `SELECT oi.sku_id AS "skuId",
                oi.product_id AS "productId",
                oi.product_snapshot->>'name' AS name,
                oi.product_snapshot->>'skuCode' AS "snapshotSkuCode",
                SUM(oi.quantity)::int AS sold,
                SUM(oi.line_total_amount)::text AS revenue
         FROM commerce.order_items oi
         INNER JOIN commerce.orders o ON o.id = oi.order_id
         WHERE oi.seller_id = $1
           AND o.status NOT IN ('CANCELLED', 'PENDING_PAYMENT')
         GROUP BY oi.sku_id, oi.product_id, oi.product_snapshot->>'name',
                  oi.product_snapshot->>'skuCode'
         ORDER BY sold DESC, revenue DESC
         LIMIT 10`,
        [sellerId],
      ),
      this.getSellerBalances(sellerId),
    ]);
    const stockBySku = new Map(
      balances.map((row) => [row.sku_id, Number(row.available_qty)]),
    );

    return {
      sellerId,
      topProducts: sales.map((row: Record<string, unknown>) => ({
        name: row.name ?? 'Sản phẩm',
        sku: row.snapshotSkuCode ?? row.skuId,
        sold: Number(row.sold ?? 0),
        revenue: String(row.revenue ?? '0'),
        stock: stockBySku.get(String(row.skuId)) ?? 0,
      })),
    };
  }

  async getLowStock(sellerId: string) {
    const [skus, balances] = await Promise.all([
      this.getSellerSkus(sellerId),
      this.getSellerBalances(sellerId),
    ]);
    const skuById = new Map(skus.map((sku) => [sku.skuId, sku]));

    return {
      sellerId,
      lowStock: balances
        .map((balance) => ({
          productName: skuById.get(balance.sku_id)?.productName ?? 'Sản phẩm',
          sku: skuById.get(balance.sku_id)?.skuCode ?? balance.sku_id,
          stock: Number(balance.available_qty),
        }))
        .filter((item) => item.stock <= 7),
    };
  }

  private async getSellerSkus(sellerId: string): Promise<SellerDashboardSku[]> {
    return this.internalGet<SellerDashboardSku[]>(
      `${this.catalogUrl}/internal/sellers/${encodeURIComponent(sellerId)}/skus`,
      'CATALOG_UNAVAILABLE',
      process.env.SERVICE_TOKEN_COMMERCE,
      'x-service-token',
    );
  }

  private async getSellerBalances(
    sellerId: string,
    sellerSkus?: SellerDashboardSku[],
  ): Promise<SellerDashboardBalance[]> {
    const skus = sellerSkus ?? (await this.getSellerSkus(sellerId));
    if (skus.length === 0) return [];
    const skuIds = skus.map((sku) => sku.skuId).join(',');
    return this.internalGet<SellerDashboardBalance[]>(
      `${this.fulfillmentUrl}/internal/inventory/balances?skuIds=${encodeURIComponent(skuIds)}`,
      'FULFILLMENT_UNAVAILABLE',
      process.env.FULFILLMENT_API_TOKEN,
      'authorization',
    );
  }

  async getSellerInventory(
    sellerId: string,
    query: Partial<QuerySellerInventoryDto> = {},
  ) {
    const skus = await this.getSellerSkus(sellerId);
    const balances = await this.getSellerBalances(sellerId, skus);
    const skuById = new Map(skus.map((sku) => [sku.skuId, sku]));
    const search = query.search?.trim().toLocaleLowerCase();
    const filtered = balances
      .filter((balance) => skuById.has(balance.sku_id))
      .map((balance) => {
        const sku = skuById.get(balance.sku_id)!;
        return {
          skuId: sku.skuId,
          skuCode: sku.skuCode,
          productId: sku.productId,
          productName: sku.productName,
          warehouseId: balance.warehouse_id,
          warehouseCode: balance.warehouse_code,
          warehouseName: balance.warehouse_name,
          totalQty: balance.total_qty,
          availableQty: balance.available_qty,
          reservedQty: balance.reserved_qty,
          unavailableQty: balance.unavailable_qty,
        };
      })
      .filter((item) => {
        if (!search) return true;
        return [
          item.productName,
          item.skuCode,
          item.warehouseCode,
          item.warehouseName,
        ]
          .filter(Boolean)
          .some((value) => value!.toLocaleLowerCase().includes(search));
      });
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const total = filtered.length;

    return {
      sellerId,
      items: filtered.slice((page - 1) * limit, page * limit),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  private async internalGet<T>(
    url: string,
    code: string,
    token?: string,
    tokenHeader = 'authorization',
  ): Promise<T> {
    try {
      const response = await fetch(url, {
        headers: token
          ? {
              [tokenHeader]:
                tokenHeader === 'authorization' ? `Bearer ${token}` : token,
            }
          : {},
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) throw new Error(`${response.status}`);
      const body = (await response.json()) as { data?: T } | T;
      if (
        body &&
        typeof body === 'object' &&
        'data' in body &&
        body.data !== undefined
      ) {
        return body.data;
      }
      return body as T;
    } catch {
      throw new ServiceUnavailableException({
        code,
        message: 'Seller dashboard data source is unavailable.',
      });
    }
  }
}
