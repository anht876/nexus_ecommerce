import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CreateRefundDto } from '../payments/dto/create-refund.dto.js';
import { OrderPaymentOperationsService } from '../payments/order-payment-operations.service.js';
import { QueryAdminOrdersDto } from './dto/query-admin-orders.dto.js';
import {
  AdminOrderRefundDto,
  AdminOrderStatusDto,
} from './dto/admin-order-actions.dto.js';

type AdminActor = { id: string };

const VALID_STATUSES = new Set([
  'PENDING_PAYMENT',
  'PAID',
  'PROCESSING',
  'SHIPPED',
  'COMPLETED',
  'CANCELLED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
]);

@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly db: DataSource,
    private readonly paymentOperations: OrderPaymentOperationsService,
  ) {}

  async list(query: QueryAdminOrdersDto) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const offset = (page - 1) * limit;
    const conditions: string[] = [];
    const params: unknown[] = [];

    const add = (sql: string, value: unknown) => {
      params.push(value);
      conditions.push(sql.replace('$VALUE', `$${params.length}`));
    };

    if (query.status) add('o.status = $VALUE', query.status);
    if (query.paymentStatus)
      add('o.payment_status = $VALUE', query.paymentStatus);
    if (query.orderNumber)
      add('o.order_number ILIKE $VALUE', `%${query.orderNumber.trim()}%`);
    if (query.buyerUserId) add('o.buyer_user_id = $VALUE', query.buyerUserId);
    if (query.sellerId) add('oi.seller_id = $VALUE', query.sellerId);
    if (query.startDate)
      add('o.placed_at >= $VALUE::timestamptz', query.startDate);
    if (query.endDate) add('o.placed_at <= $VALUE::timestamptz', query.endDate);

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRows = await this.db.query(
      `SELECT COUNT(DISTINCT o.id)::int AS total
       FROM commerce.orders o
       LEFT JOIN commerce.order_items oi ON oi.order_id = o.id
       ${where}`,
      params,
    );
    const total = Number(countRows[0]?.total || 0);
    const listParams = [...params, limit, offset];
    const rows = await this.db.query(
      `SELECT o.id, o.order_number AS "orderNumber", o.buyer_user_id AS "buyerUserId",
              o.status, o.payment_status AS "paymentStatus", o.currency_code AS "currencyCode",
              o.total_amount AS "totalAmount", o.placed_at AS "createdAt", o.updated_at AS "updatedAt",
              o.address_snapshot AS "shippingAddress",
              ARRAY_REMOVE(ARRAY_AGG(DISTINCT oi.seller_id), NULL) AS "sellerIds",
              COUNT(DISTINCT oi.id)::int AS "itemCount"
       FROM commerce.orders o
       LEFT JOIN commerce.order_items oi ON oi.order_id = o.id
       ${where}
       GROUP BY o.id
       ORDER BY o.placed_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );
    return {
      items: rows,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  async detail(orderId: string) {
    const orders = await this.db.query(
      `SELECT o.id, o.order_number AS "orderNumber", o.buyer_user_id AS "buyerUserId",
              o.status, o.payment_status AS "paymentStatus", o.currency_code AS "currencyCode",
              o.total_amount AS "totalAmount", o.subtotal_amount AS "subtotalAmount",
              o.discount_amount AS "discountAmount", o.shipping_amount AS "shippingAmount",
              o.tax_amount AS "taxAmount", o.address_snapshot AS "shippingAddress",
              o.pricing_snapshot AS "pricingSnapshot", o.placed_at AS "createdAt", o.updated_at AS "updatedAt"
       FROM commerce.orders o WHERE o.id = $1`,
      [orderId],
    );
    const order = orders[0];
    if (!order)
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order does not exist.',
      });

    const [items, history, payments, refunds, invoices] = await Promise.all([
      this.db.query(
        `SELECT id, product_id AS "productId", seller_id AS "sellerId", sku_id AS "skuId",
                product_snapshot AS "productSnapshot", quantity,
                unit_price_amount AS "unitPriceAmount", line_total_amount AS "lineTotalAmount"
         FROM commerce.order_items WHERE order_id = $1 ORDER BY created_at ASC`,
        [orderId],
      ),
      this.db.query(
        `SELECT previous_status AS "previousStatus", new_status AS "newStatus",
                reason_code AS "reasonCode", metadata, created_at AS "createdAt"
         FROM commerce.order_status_history WHERE order_id = $1 ORDER BY created_at ASC`,
        [orderId],
      ),
      this.db.query(
        `SELECT id, provider, provider_payment_id AS "providerPaymentId", status, amount,
                currency_code AS "currencyCode", payment_method AS "paymentMethod", created_at AS "createdAt"
         FROM commerce.payments WHERE order_id = $1 ORDER BY created_at DESC`,
        [orderId],
      ),
      this.db.query(
        `SELECT id, status, amount, currency_code AS "currencyCode", reason_code AS "reasonCode",
                provider_refund_id AS "providerRefundId", reconciliation_required AS "reconciliationRequired",
                created_at AS "createdAt" FROM commerce.refunds WHERE order_id = $1 ORDER BY created_at DESC`,
        [orderId],
      ),
      this.db.query(
        `SELECT id, invoice_number AS "invoiceNumber", status, total_amount AS "totalAmount",
                currency_code AS "currencyCode", issued_at AS "issuedAt", created_at AS "createdAt"
         FROM commerce.invoices WHERE order_id = $1`,
        [orderId],
      ),
    ]);
    return {
      ...order,
      items,
      statusHistory: history,
      payments,
      refunds,
      invoices,
    };
  }

  async updateStatus(
    orderId: string,
    dto: AdminOrderStatusDto,
    actor: AdminActor,
  ) {
    if (
      !VALID_STATUSES.has(dto.status) ||
      dto.status === 'CANCELLATION_PENDING'
    ) {
      throw new BadRequestException({
        code: 'ORDER_STATUS_INVALID',
        message: 'Unsupported order status.',
      });
    }
    return this.db.transaction(async (manager) => {
      const rows = await manager.query(
        `SELECT id, status, payment_status, buyer_user_id AS "buyerId"
         FROM commerce.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = rows[0];
      if (!order)
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: 'Order does not exist.',
        });
      if (!this.isAllowedTransition(order.status, dto.status)) {
        throw new ConflictException({
          code: 'ORDER_STATUS_TRANSITION_INVALID',
          message: 'This order cannot move to the requested status.',
        });
      }
      const updated = await manager.query(
        `UPDATE commerce.orders SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING id, status, payment_status AS "paymentStatus", updated_at AS "updatedAt"`,
        [orderId, dto.status],
      );
      await this.insertHistory(
        manager,
        orderId,
        order.status,
        dto.status,
        dto.reason || 'ADMIN_STATUS_UPDATE',
      );
      await this.insertOutbox(
        manager,
        orderId,
        'commerce.order.status_updated',
        {
          orderId,
          previousStatus: order.status,
          status: dto.status,
          actorId: actor.id,
          buyerId: order.buyerId,
          orderCompletedPublishedAt: null,
        },
      );
      return updated[0];
    });
  }

  async cancel(orderId: string, actor: AdminActor, idempotencyKey: string) {
    return this.paymentOperations.cancelOrderAsAdmin(
      actor.id,
      orderId,
      idempotencyKey,
    );
  }

  async refund(
    orderId: string,
    actor: AdminActor,
    idempotencyKey: string,
    dto: AdminOrderRefundDto,
  ) {
    const input: CreateRefundDto = {
      amount: dto.amount,
      reasonCode: dto.reasonCode,
      reason: dto.reason,
    };
    return this.paymentOperations.requestRefundAsAdmin(
      actor.id,
      orderId,
      idempotencyKey,
      input,
    );
  }

  private isAllowedTransition(current: string, next: string): boolean {
    if (current === next) return true;
    const allowed: Record<string, string[]> = {
      PENDING_PAYMENT: ['PAID', 'CANCELLED'],
      PAID: ['PROCESSING', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED'],
      PROCESSING: ['SHIPPED', 'CANCELLED'],
      SHIPPED: ['COMPLETED'],
      COMPLETED: [],
      CANCELLED: [],
      PARTIALLY_REFUNDED: ['REFUNDED'],
      REFUNDED: [],
    };
    return allowed[current]?.includes(next) ?? false;
  }

  private async insertHistory(
    manager: { query: (sql: string, params: unknown[]) => Promise<unknown> },
    orderId: string,
    previous: string,
    next: string,
    reasonCode: string,
  ) {
    await manager.query(
      `INSERT INTO commerce.order_status_history (id, order_id, previous_status, new_status, reason_code, metadata) VALUES ($1, $2, $3, $4, $5, '{}'::jsonb)`,
      [randomUUID(), orderId, previous, next, reasonCode],
    );
  }

  private async insertOutbox(
    manager: { query: (sql: string, params: unknown[]) => Promise<unknown> },
    orderId: string,
    eventType: string,
    payload: Record<string, unknown>,
  ) {
    await manager.query(
      `INSERT INTO commerce.outbox_events (id, event_type, aggregate_type, aggregate_id, payload) VALUES ($1, $2, 'ORDER', $3, $4::jsonb)`,
      [randomUUID(), eventType, orderId, JSON.stringify(payload)],
    );
  }
}
