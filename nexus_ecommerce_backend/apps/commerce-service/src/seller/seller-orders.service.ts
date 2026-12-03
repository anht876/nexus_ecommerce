import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { QuerySellerOrdersDto } from './dto/query-seller-orders.dto.js';

@Injectable()
export class SellerOrdersService {
  constructor(private readonly db: DataSource) {}

  async listOrders(sellerId: string, query: QuerySellerOrdersDto) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const offset = (page - 1) * limit;

    const conditions: string[] = ['oi.seller_id = $1'];
    const params: unknown[] = [sellerId];

    if (query.status) {
      params.push(query.status);
      conditions.push(`o.status = $${params.length}`);
    }

    if (query.paymentStatus) {
      params.push(query.paymentStatus);
      conditions.push(`o.payment_status = $${params.length}`);
    }

    if (query.orderNumber) {
      params.push(`%${query.orderNumber.trim()}%`);
      conditions.push(`o.order_number ILIKE $${params.length}`);
    }

    if (query.startDate) {
      params.push(query.startDate);
      conditions.push(`o.placed_at >= $${params.length}::timestamptz`);
    }

    if (query.endDate) {
      params.push(query.endDate);
      conditions.push(`o.placed_at <= $${params.length}::timestamptz`);
    }

    const whereClause = conditions.join(' AND ');

    const countResult = await this.db.query(
      `SELECT COUNT(DISTINCT o.id)::int AS total
       FROM commerce.orders o
       INNER JOIN commerce.order_items oi ON oi.order_id = o.id
       WHERE ${whereClause}`,
      params,
    );
    const total = countResult[0]?.total || 0;

    const listParams = [...params, limit, offset];
    const orders = await this.db.query(
      `SELECT o.id, o.order_number AS "orderNumber", o.status,
              o.payment_status AS "paymentStatus", o.currency_code AS "currencyCode",
              o.placed_at AS "placedAt",
              o.address_snapshot->>'recipientName' AS "recipientName",
              o.address_snapshot->>'city' AS "city",
              SUM(oi.line_total_amount) AS "sellerSubtotalAmount",
              COUNT(oi.id)::int AS "sellerItemCount"
       FROM commerce.orders o
       INNER JOIN commerce.order_items oi ON oi.order_id = o.id
       WHERE ${whereClause}
       GROUP BY o.id, o.order_number, o.status, o.payment_status, o.currency_code, o.placed_at, o.address_snapshot
       ORDER BY o.placed_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    return {
      items: orders,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getOrderDetail(sellerId: string, orderId: string) {
    const orders = await this.db.query(
      `SELECT o.id, o.order_number AS "orderNumber", o.status,
              o.payment_status AS "paymentStatus", o.currency_code AS "currencyCode",
              o.placed_at AS "placedAt", o.payment_deadline AS "paymentDeadline",
              o.address_snapshot AS "shippingAddress"
       FROM commerce.orders o
       WHERE o.id = $1`,
      [orderId],
    );

    const order = orders[0];
    if (!order) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order does not exist.',
      });
    }

    // Only fetch items belonging to this specific seller
    const items = await this.db.query(
      `SELECT oi.id, oi.sku_id AS "skuId", oi.product_snapshot AS "productSnapshot",
              oi.quantity, oi.unit_price_amount AS "unitPriceAmount",
              oi.discount_amount AS "discountAmount", oi.line_total_amount AS "lineTotalAmount"
       FROM commerce.order_items oi
       WHERE oi.order_id = $1 AND oi.seller_id = $2`,
      [orderId, sellerId],
    );

    if (items.length === 0) {
      throw new NotFoundException({
        code: 'SELLER_ORDER_ITEM_NOT_FOUND',
        message: 'No items in this order belong to your seller account.',
      });
    }

    const sellerTotal = items.reduce(
      (sum: bigint, item: { lineTotalAmount: string }) =>
        sum + BigInt(item.lineTotalAmount),
      0n,
    );

    return {
      ...order,
      sellerTotalAmount: sellerTotal.toString(),
      items,
    };
  }

  async getOrderStatistics(sellerId: string) {
    const stats = await this.db.query(
      `SELECT o.status, COUNT(DISTINCT o.id)::int AS count,
              COALESCE(SUM(oi.line_total_amount), 0)::text AS "totalAmount"
       FROM commerce.orders o
       INNER JOIN commerce.order_items oi ON oi.order_id = o.id
       WHERE oi.seller_id = $1
       GROUP BY o.status`,
      [sellerId],
    );

    const totalOrdersResult = await this.db.query(
      `SELECT COUNT(DISTINCT o.id)::int AS "totalOrders",
              COALESCE(SUM(oi.line_total_amount), 0)::text AS "lifetimeRevenue"
       FROM commerce.orders o
       INNER JOIN commerce.order_items oi ON oi.order_id = o.id
       WHERE oi.seller_id = $1 AND o.status IN ('PAID', 'PROCESSING', 'SHIPPED', 'COMPLETED')`,
      [sellerId],
    );

    return {
      byStatus: stats,
      summary: totalOrdersResult[0] || { totalOrders: 0, lifetimeRevenue: '0' },
    };
  }

  async getOrderPaymentStatus(sellerId: string, orderId: string) {
    await this.getOrderDetail(sellerId, orderId); // Check permission & existence

    const payments = await this.db.query(
      `SELECT p.id, p.provider, p.status, p.amount, p.currency_code AS "currencyCode",
              p.payment_method AS "paymentMethod", p.created_at AS "createdAt"
       FROM commerce.payments p
       WHERE p.order_id = $1
       ORDER BY p.created_at DESC`,
      [orderId],
    );

    return {
      orderId,
      payments,
    };
  }

  async getOrderInvoices(sellerId: string, orderId: string) {
    await this.getOrderDetail(sellerId, orderId); // Check permission & existence

    const invoices = await this.db.query(
      `SELECT id, invoice_number AS "invoiceNumber", status, total_amount AS "totalAmount",
              currency_code AS "currencyCode", issued_at AS "issuedAt", created_at AS "createdAt"
       FROM commerce.invoices
       WHERE order_id = $1`,
      [orderId],
    );

    return {
      orderId,
      invoices,
    };
  }
}
