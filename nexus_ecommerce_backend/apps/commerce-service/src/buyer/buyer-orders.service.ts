import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { QueryBuyerOrdersDto } from './dto/query-buyer-orders.dto.js';
import {
  INVOICE_STORAGE,
  InvoiceStorage,
} from '../invoices/invoice-storage.js';

interface IdentityRatingProjection {
  hasRated: boolean;
  score: number | null;
  comment: string | null;
  submittedAt: string | null;
}

interface ShipmentProjection {
  id: string;
  carrier: string | null;
  serviceType: string | null;
  shippingFee: string | number | null;
  currencyCode: string;
  trackingNumber: string | null;
  status: string;
  addressSnapshot: unknown;
  requestedAt: string | Date | null;
  createdAt: string | Date;
  updatedAt: string | Date;
  events: Array<{
    externalStatus: string | null;
    internalStatus: string;
    occurredAt: string | Date | null;
  }>;
}

const ORDER_STATUS_MAP: Record<string, string> = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  CANCELLATION_PENDING: 'REFUND_PENDING',
  PAID: 'PAID',
  PROCESSING: 'PROCESSING',
  SHIPPED: 'SHIPPING',
  COMPLETED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  PARTIALLY_REFUNDED: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
};

const PAYMENT_STATUS_MAP: Record<string, string> = {
  UNPAID: 'UNPAID',
  PENDING: 'UNPAID',
  PAID: 'PAID',
  FAILED: 'UNPAID',
  CANCELLED: 'CANCELLED',
  PARTIALLY_REFUNDED: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
};

const PAYMENT_LABELS: Record<string, string> = {
  CARD: 'Thẻ ngân hàng',
  COD: 'Thanh toán khi nhận hàng',
  VNPAY: 'VNPay',
  PAYOS: 'PayOS',
  MOCK: 'Thanh toán thử nghiệm',
};

type JsonObject = Record<string, unknown>;

@Injectable()
export class BuyerOrdersService {
  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    @Inject(INVOICE_STORAGE) private readonly invoiceStorage: InvoiceStorage,
  ) {}

  async listOrders(buyerId: string, query: QueryBuyerOrdersDto) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const offset = (page - 1) * limit;
    const { where, params } = this.buildWhere(buyerId, query);

    const countRows = await this.db.query(
      `SELECT COUNT(*)::int AS total
       FROM commerce.orders o
       WHERE ${where}`,
      params,
    );
    const total = Number(countRows[0]?.total ?? 0);
    const listParams = [...params, limit, offset];
    const rows = await this.db.query(
      `SELECT o.id, o.order_number AS "orderNumber", o.status,
              o.payment_status AS "paymentStatus", o.currency_code AS "currencyCode",
              o.subtotal_amount AS "subtotalAmount",
              o.discount_amount AS "discountAmount",
              o.shipping_amount AS "shippingAmount",
              o.total_amount AS "totalAmount", o.payment_deadline AS "paymentDeadline",
              o.placed_at AS "placedAt",
              o.created_at AS "createdAt", o.updated_at AS "updatedAt",
              o.source_type AS "sourceType", o.payment_method AS "orderPaymentMethod",
              p.payment_method AS "paymentMethod", p.provider,
              p.status AS "latestPaymentStatus", p.paid_at AS "paidAt",
              COUNT(oi.id)::int AS "itemCount",
              COALESCE(
                jsonb_agg(
                  jsonb_build_object(
                    'id', oi.id,
                    'skuId', oi.sku_id,
                    'productSnapshot', oi.product_snapshot,
                    'quantity', oi.quantity,
                    'unitPriceAmount', oi.unit_price_amount,
                    'lineTotalAmount', oi.line_total_amount
                  ) ORDER BY oi.created_at
                ) FILTER (WHERE oi.id IS NOT NULL), '[]'::jsonb
              ) AS items
       FROM commerce.orders o
       LEFT JOIN commerce.order_items oi ON oi.order_id = o.id
       LEFT JOIN LATERAL (
         SELECT payment_method, provider, status, paid_at
         FROM commerce.payments
         WHERE order_id = o.id
         ORDER BY attempt_number DESC, created_at DESC
         LIMIT 1
       ) p ON TRUE
       WHERE ${where}
       GROUP BY o.id, p.payment_method, p.provider, p.status, p.paid_at,
                o.payment_method
       ORDER BY ${this.orderBy(query.sort)}
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    return {
      items: rows.map((row: Record<string, unknown>) => this.toSummary(row)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getOrderDetail(buyerId: string, orderId: string) {
    const orders = await this.db.query(
      `SELECT o.id, o.order_number AS "orderNumber", o.buyer_user_id AS "buyerUserId",
              o.status, o.payment_status AS "paymentStatus", o.currency_code AS "currencyCode",
              o.source_type AS "sourceType", o.source_id AS "sourceId",
              o.address_snapshot AS "shippingAddress",
              o.pricing_snapshot AS "pricingSnapshot",
              o.subtotal_amount AS "subtotalAmount", o.discount_amount AS "discountAmount",
              o.shipping_amount AS "shippingAmount", o.tax_amount AS "taxAmount",
              o.total_amount AS "totalAmount", o.payment_deadline AS "paymentDeadline",
              o.payment_method AS "orderPaymentMethod",
              o.placed_at AS "placedAt", o.created_at AS "createdAt", o.updated_at AS "updatedAt"
       FROM commerce.orders o
       WHERE o.id = $1
         AND o.buyer_user_id = $2
         AND o.status <> 'CANCELLED'
         AND COALESCE(
           (
             SELECT p.status
             FROM commerce.payments p
             WHERE p.order_id = o.id
             ORDER BY p.attempt_number DESC, p.created_at DESC
             LIMIT 1
           ),
           ''
         ) <> 'CANCELLED'`,
      [orderId, buyerId],
    );
    const order = orders[0] as Record<string, unknown> | undefined;
    if (!order) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order was not found for this user.',
      });
    }

    const [items, history, payments, refunds, invoices, rating, shipments] =
      await Promise.all([
        this.db.query(
          `SELECT oi.id, oi.product_id AS "productId", oi.sku_id AS "skuId",
                  oi.product_snapshot AS "productSnapshot", oi.quantity,
                  oi.unit_price_amount AS "unitPriceAmount",
                  oi.discount_amount AS "discountAmount",
                  oi.line_total_amount AS "lineTotalAmount"
           FROM commerce.order_items oi
           WHERE oi.order_id = $1
           ORDER BY oi.created_at, oi.id`,
          [orderId],
        ),
        this.db.query(
          `SELECT id, previous_status AS "previousStatus", new_status AS "newStatus",
                  reason_code AS "reasonCode", metadata, created_at AS "createdAt"
           FROM commerce.order_status_history
           WHERE order_id = $1
           ORDER BY created_at, id`,
          [orderId],
        ),
        this.db.query(
          `SELECT id, provider, provider_payment_id AS "providerReference",
                  status, currency_code AS "currencyCode", amount,
                  payment_method AS "paymentMethod", failure_code AS "failureCode",
                  paid_at AS "paidAt", created_at AS "createdAt"
           FROM commerce.payments
           WHERE order_id = $1
           ORDER BY attempt_number DESC, created_at DESC`,
          [orderId],
        ),
        this.db.query(
          `SELECT id, payment_id AS "paymentId", status, currency_code AS "currencyCode",
                  amount, reason_code AS "reasonCode", reason,
                  provider_refund_id AS "providerRefundReference",
                  failure_code AS "failureCode", requested_at AS "requestedAt",
                  completed_at AS "completedAt", created_at AS "createdAt"
           FROM commerce.refunds
           WHERE order_id = $1
           ORDER BY created_at DESC`,
          [orderId],
        ),
        this.db.query(
          `SELECT id, invoice_number AS "invoiceNumber", status,
                  currency_code AS "currencyCode", total_amount AS "totalAmount",
                  storage_reference AS "storageReference", generated_at AS "generatedAt",
                  issued_at AS "issuedAt", created_at AS "createdAt"
           FROM commerce.invoices
           WHERE order_id = $1
           ORDER BY created_at DESC`,
          [orderId],
        ),
        this.getRatingProjection(orderId, buyerId),
        this.getShipmentProjection(orderId),
      ]);

    const ratingProjection =
      (rating as IdentityRatingProjection | null) ?? null;
    const payment = (payments[0] as Record<string, unknown> | undefined) ?? {};
    const shipment = (shipments[0] as ShipmentProjection | undefined) ?? null;
    const status = String(order.status);

    return {
      ...this.toSummary({
        ...order,
        items,
        paymentMethod: payment.paymentMethod,
        provider: payment.provider,
        latestPaymentStatus: payment.status,
        hasRatedSeller: Boolean(ratingProjection?.hasRated),
      }),
      paymentDeadline: order.paymentDeadline ?? null,
      pricingSnapshot: this.parseJson(order.pricingSnapshot),
      subtotal: this.money(order.subtotalAmount),
      discountAmount: this.money(order.discountAmount),
      taxAmount: this.money(order.taxAmount),
      shippingAddress: this.toShippingAddress(order.shippingAddress),
      items: items.map((item: Record<string, unknown>) => this.toItem(item)),
      statusHistory: history.map((entry: Record<string, unknown>) =>
        this.toStatusHistoryEntry(entry),
      ),
      payments: payments.map((entry: Record<string, unknown>) =>
        this.toPayment(entry),
      ),
      refunds: refunds.map((entry: Record<string, unknown>) =>
        this.toRefund(entry),
      ),
      invoices: invoices.map((entry: Record<string, unknown>) =>
        this.toInvoice(entry),
      ),
      refund: this.toRefundSummary(refunds),
      sellerRating: ratingProjection?.hasRated
        ? {
            rating: Number(ratingProjection.score),
            comment: ratingProjection.comment ?? undefined,
            submittedAt:
              ratingProjection.submittedAt ?? new Date(0).toISOString(),
          }
        : undefined,
      buyerNote:
        this.stringValue(this.parseJson(order.pricingSnapshot).buyerNote, '') ||
        undefined,
      cancellationReason:
        status === 'CANCELLED' ? this.statusReason(history) : undefined,
      trackingCode: shipment?.trackingNumber ?? undefined,
      shippingMethod: shipment?.serviceType ?? undefined,
      shippingStatusLabel: shipment
        ? this.shippingStatusLabel(shipment.status)
        : undefined,
      shippingMilestones:
        shipment?.events.map((event) => ({
          status: this.shippingStatusLabel(event.internalStatus),
          timestamp: event.occurredAt,
          description: event.externalStatus ?? undefined,
        })) ?? [],
      shipment: shipment
        ? {
            id: shipment.id,
            carrier: shipment.carrier,
            status: shipment.status,
            shippingFee: this.money(shipment.shippingFee),
            currencyCode: shipment.currencyCode,
            address: this.parseJson(shipment.addressSnapshot),
            requestedAt: shipment.requestedAt,
            createdAt: shipment.createdAt,
            updatedAt: shipment.updatedAt,
          }
        : null,
    };
  }

  async getStatusHistory(buyerId: string, orderId: string) {
    const orders = await this.db.query(
      `SELECT id FROM commerce.orders WHERE id = $1 AND buyer_user_id = $2`,
      [orderId, buyerId],
    );
    if (!orders[0]) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order was not found for this user.',
      });
    }
    const rows = await this.db.query(
      `SELECT id, previous_status AS "previousStatus", new_status AS "newStatus",
              reason_code AS "reasonCode", metadata, created_at AS "createdAt"
       FROM commerce.order_status_history
       WHERE order_id = $1
       ORDER BY created_at, id`,
      [orderId],
    );
    return {
      orderId,
      items: rows.map((entry: Record<string, unknown>) =>
        this.toStatusHistoryEntry(entry),
      ),
    };
  }

  private async getRatingProjection(
    orderId: string,
    buyerId: string,
  ): Promise<IdentityRatingProjection | null> {
    const gatewayBase = (
      this.config.get<string>('GATEWAY_BASE_URL') ??
      this.config.get<string>('API_GATEWAY_URL') ??
      'http://127.0.0.1:3000'
    ).replace(/\/+$/, '');
    const token = this.config.get<string>('SERVICE_TOKEN_COMMERCE');
    if (!token || token.length < 32) return null;
    try {
      const response = await fetch(
        `${gatewayBase}/internal/v1/identity/internal/service-auth/orders/${encodeURIComponent(orderId)}/rating`,
        {
          headers: {
            'x-calling-service': 'commerce',
            'x-service-token': token,
            'x-buyer-user-id': buyerId,
          },
          signal: AbortSignal.timeout(2500),
        },
      );
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('IDENTITY_RATING_UNAVAILABLE');
      const payload = (await response.json()) as {
        data?: IdentityRatingProjection | null;
      };
      return payload.data ?? null;
    } catch {
      return null;
    }
  }

  private async getShipmentProjection(
    orderId: string,
  ): Promise<ShipmentProjection[]> {
    const gatewayBase = (
      this.config.get<string>('GATEWAY_BASE_URL') ??
      this.config.get<string>('API_GATEWAY_URL') ??
      'http://127.0.0.1:3000'
    ).replace(/\/+$/, '');
    const token = this.config.get<string>('SERVICE_TOKEN_COMMERCE');
    if (!token || token.length < 32) return [];
    try {
      const response = await fetch(
        `${gatewayBase}/internal/v1/fulfillment/internal/shipping/orders/${encodeURIComponent(orderId)}`,
        {
          headers: {
            'x-calling-service': 'commerce',
            'x-service-token': token,
          },
          signal: AbortSignal.timeout(2500),
        },
      );
      if (response.status === 404) return [];
      if (!response.ok) throw new Error('FULFILLMENT_UNAVAILABLE');
      const payload = (await response.json()) as {
        data?: ShipmentProjection[];
      };
      return Array.isArray(payload.data) ? payload.data : [];
    } catch {
      return [];
    }
  }

  private orderBy(sort: QueryBuyerOrdersDto['sort']): string {
    switch (sort) {
      case 'OLDEST':
        return 'o.placed_at ASC, o.id ASC';
      case 'AMOUNT_DESC':
        return 'o.total_amount DESC, o.id DESC';
      case 'AMOUNT_ASC':
        return 'o.total_amount ASC, o.id ASC';
      default:
        return 'o.placed_at DESC, o.id DESC';
    }
  }

  private buildWhere(buyerId: string, query: QueryBuyerOrdersDto) {
    const conditions = [
      'o.buyer_user_id = $1',
      "o.status <> 'CANCELLED'",
      `COALESCE(
        (
          SELECT p.status
          FROM commerce.payments p
          WHERE p.order_id = o.id
          ORDER BY p.attempt_number DESC, p.created_at DESC
          LIMIT 1
        ),
        ''
      ) <> 'CANCELLED'`,
    ];
    const params: unknown[] = [buyerId];

    if (query.status?.length) {
      params.push(query.status);
      conditions.push(`o.status = ANY($${params.length}::text[])`);
    }
    if (query.paymentStatus) {
      params.push(query.paymentStatus);
      conditions.push(`o.payment_status = $${params.length}`);
    }
    if (query.orderNumber?.trim()) {
      params.push(`%${query.orderNumber.trim()}%`);
      conditions.push(`o.order_number ILIKE $${params.length}`);
    }
    if (query.startDate) {
      params.push(query.startDate);
      conditions.push(`o.placed_at >= $${params.length}::timestamptz`);
    }
    if (query.endDate) {
      params.push(query.endDate);
      conditions.push(
        `o.placed_at < ($${params.length}::date + INTERVAL '1 day')`,
      );
    }

    return { where: conditions.join(' AND '), params };
  }

  private toSummary(row: Record<string, unknown>) {
    const items = Array.isArray(row.items)
      ? (row.items as Array<Record<string, unknown>>)
      : [];
    const first = items[0];
    const firstSnapshot = this.parseJson(first?.productSnapshot);
    const payment = this.parseJson(row.payment);
    const paymentMethod = this.stringValue(
      row.orderPaymentMethod,
      this.stringValue(
        row.paymentMethod,
        this.stringValue(payment.paymentMethod, row.provider ?? 'UNKNOWN'),
      ),
    );
    const status = String(row.status);
    const paymentStatus = String(row.paymentStatus);
    const latestPaymentStatus = String(
      row.latestPaymentStatus ?? '',
    ).toUpperCase();
    const displayedPaymentStatus =
      latestPaymentStatus === 'CANCELLED' ? latestPaymentStatus : paymentStatus;

    return {
      id: String(row.id),
      orderCode: String(row.orderNumber),
      status: ORDER_STATUS_MAP[status] ?? status,
      paymentStatus:
        PAYMENT_STATUS_MAP[displayedPaymentStatus] ?? displayedPaymentStatus,
      paymentMethod,
      paymentLabel: PAYMENT_LABELS[paymentMethod] ?? paymentMethod,
      shippingFee: this.money(row.shippingAmount),
      itemCount: Number(row.itemCount ?? items.length),
      totalAmount: this.money(row.totalAmount),
      paymentDeadline: this.isoDateOrNull(row.paymentDeadline),
      thumbnailUrl: this.stringValue(
        firstSnapshot.imageUrl ?? firstSnapshot.thumbnailUrl,
        '',
      ),
      sellerName: this.snapshotSellerName(firstSnapshot),
      firstProductName: this.stringValue(firstSnapshot.name, 'Sản phẩm'),
      previewItems: items.slice(0, 3).map((item) => this.toPreviewItem(item)),
      eligibleForCancellation: ['PENDING_PAYMENT', 'PAID'].includes(status),
      eligibleForRating: status === 'COMPLETED' && row.hasRatedSeller !== true,
      hasRatedSeller: Boolean(row.hasRatedSeller),
      isAuctionOrder: String(row.sourceType) === 'AUCTION',
      createdAt: row.createdAt ?? row.placedAt,
      updatedAt: row.updatedAt,
    };
  }

  private toItem(item: Record<string, unknown>) {
    const snapshot = this.parseJson(item.productSnapshot);
    return {
      id: String(item.id),
      productName: this.stringValue(snapshot.name, 'Sản phẩm'),
      sku: this.stringValue(snapshot.skuCode, item.skuId),
      variant: this.variantLabel(snapshot.skuAttributes ?? snapshot.variant),
      imageUrl: this.stringValue(
        snapshot.imageUrl ?? snapshot.thumbnailUrl,
        '',
      ),
      quantity: Number(item.quantity),
      unitPrice: this.money(item.unitPriceAmount),
      lineTotal: this.money(item.lineTotalAmount),
      sellerName: this.snapshotSellerName(snapshot),
    };
  }

  private toStatusHistoryEntry(entry: Record<string, unknown>) {
    const status = String(entry.newStatus ?? '');
    const reason = this.stringValue(entry.reasonCode, '');
    return {
      status: ORDER_STATUS_MAP[status] ?? status,
      label: this.orderStatusLabel(status),
      timestamp: this.isoDate(entry.createdAt),
      ...(reason ? { description: this.statusReason([entry]) } : {}),
    };
  }

  private toPayment(entry: Record<string, unknown>) {
    const status = String(entry.status ?? '');
    return {
      id: String(entry.id),
      provider: this.stringValue(entry.provider, 'UNKNOWN'),
      providerReference: entry.providerReference ?? null,
      paymentMethod: this.stringValue(entry.paymentMethod, 'UNKNOWN'),
      status,
      paymentStatus: PAYMENT_STATUS_MAP[status] ?? status,
      amount: this.money(entry.amount),
      currencyCode: this.stringValue(entry.currencyCode, 'VND'),
      failureCode: entry.failureCode ?? null,
      paidAt: this.isoDateOrNull(entry.paidAt),
      createdAt: this.isoDate(entry.createdAt),
    };
  }

  private toRefund(entry: Record<string, unknown>) {
    return {
      id: String(entry.id),
      paymentId: entry.paymentId ?? null,
      status: String(entry.status ?? 'PENDING'),
      amount: this.money(entry.amount),
      currencyCode: this.stringValue(entry.currencyCode, 'VND'),
      reasonCode: entry.reasonCode ?? null,
      reason: entry.reason ?? null,
      providerRefundReference: entry.providerRefundReference ?? null,
      failureCode: entry.failureCode ?? null,
      requestedAt: this.isoDate(entry.requestedAt),
      completedAt: this.isoDateOrNull(entry.completedAt),
      createdAt: this.isoDate(entry.createdAt),
    };
  }

  private toInvoice(entry: Record<string, unknown>) {
    const status = String(entry.status ?? 'PENDING');
    const ready =
      ['GENERATED', 'ISSUED'].includes(status) &&
      Boolean(entry.storageReference);
    return {
      id: String(entry.id),
      invoiceNumber: String(entry.invoiceNumber),
      status,
      currencyCode: this.stringValue(entry.currencyCode, 'VND'),
      totalAmount: this.money(entry.totalAmount),
      storageReference: ready ? entry.storageReference : null,
      generatedAt: this.isoDateOrNull(entry.generatedAt),
      issuedAt: this.isoDateOrNull(entry.issuedAt),
      createdAt: this.isoDate(entry.createdAt),
      downloadUrl: ready ? this.invoiceDownloadUrl(String(entry.id)) : null,
    };
  }

  private invoiceDownloadUrl(invoiceId: string): string {
    return this.invoiceStorage.getSignedDownloadUrl(invoiceId);
  }

  private toRefundSummary(rows: Array<Record<string, unknown>>) {
    const active = rows.find((row) =>
      ['PENDING', 'SUCCEEDED'].includes(String(row.status)),
    );
    if (!active) return undefined;
    const status = String(active.status);
    return {
      amount: this.money(active.amount),
      status: status === 'SUCCEEDED' ? 'REFUNDED' : 'REFUND_PENDING',
      statusLabel: status === 'SUCCEEDED' ? 'Đã hoàn tiền' : 'Đang hoàn tiền',
      requestedAt: this.isoDate(active.requestedAt),
      completedAt: this.isoDateOrNull(active.completedAt) ?? undefined,
      method: this.stringValue(
        active.providerRefundReference,
        'Phương thức thanh toán ban đầu',
      ),
      reason:
        this.stringValue(active.reason, active.reasonCode ?? '') || undefined,
    };
  }

  private statusReason(history: Array<Record<string, unknown>>) {
    const entry = [...history].reverse().find((item) => item.reasonCode);
    return this.stringValue(
      entry?.reasonCode,
      'Đơn hàng đã được cập nhật trạng thái.',
    );
  }

  private shippingStatusLabel(status: string) {
    return (
      {
        PENDING: 'Chờ xử lý',
        READY_FOR_PICKUP: 'Sẵn sàng lấy hàng',
        PICKED_UP: 'Đã lấy hàng',
        IN_TRANSIT: 'Đang vận chuyển',
        OUT_FOR_DELIVERY: 'Đang giao hàng',
        DELIVERED: 'Đã giao hàng',
        FAILED: 'Giao hàng không thành công',
        RETURNED: 'Đã hoàn hàng',
        CANCELLED: 'Đã hủy vận chuyển',
      }[status] ?? status
    );
  }

  private orderStatusLabel(status: string) {
    return (
      {
        PENDING_PAYMENT: 'Chờ thanh toán',
        CANCELLATION_PENDING: 'Đang yêu cầu hoàn tiền',
        PAID: 'Đã thanh toán',
        PROCESSING: 'Đang xử lý',
        SHIPPED: 'Đang giao hàng',
        COMPLETED: 'Đã giao hàng',
        CANCELLED: 'Đã hủy',
        PARTIALLY_REFUNDED: 'Đang hoàn tiền',
        REFUNDED: 'Đã hoàn tiền',
      }[status] ?? status
    );
  }

  private snapshotSellerName(snapshot: JsonObject): string {
    const displayName = this.stringValue(
      snapshot.sellerName ?? snapshot.shopName,
      '',
    );
    return displayName || 'Người bán';
  }

  private toShippingAddress(value: unknown) {
    const address = this.parseJson(value);
    return {
      recipientName: this.stringValue(address.recipientName, ''),
      phone: this.stringValue(address.phone, ''),
      addressLine: this.stringValue(address.addressLine1, ''),
      ward: this.stringValue(address.ward, '') || undefined,
      district: this.stringValue(address.district, '') || undefined,
      city: this.stringValue(address.city, ''),
    };
  }

  private money(value: unknown): number {
    const amount = this.toAmount(value);
    const parsed = Number(amount);
    return Number.isSafeInteger(parsed) ? parsed : 0;
  }

  private isoDate(value: unknown): string {
    const date = new Date(String(value));
    return Number.isNaN(date.valueOf())
      ? new Date(0).toISOString()
      : date.toISOString();
  }

  private isoDateOrNull(value: unknown): string | null {
    if (value == null) return null;
    const date = new Date(String(value));
    return Number.isNaN(date.valueOf()) ? null : date.toISOString();
  }

  private toPreviewItem(item: Record<string, unknown>) {
    const full = this.toItem(item);
    return {
      id: full.id,
      productName: full.productName,
      variant: full.variant,
      imageUrl: full.imageUrl,
      quantity: full.quantity,
      unitPrice: full.unitPrice,
    };
  }

  private variantLabel(value: unknown): string | undefined {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return undefined;
    return (
      Object.entries(value as Record<string, unknown>)
        .map(([key, item]) => `${key}: ${String(item)}`)
        .join(', ') || undefined
    );
  }

  private parseJson(value: unknown): JsonObject {
    if (typeof value === 'string') {
      try {
        const parsed: unknown = JSON.parse(value);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as JsonObject)
          : {};
      } catch {
        return {};
      }
    }
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as JsonObject)
      : {};
  }

  private toAmount(value: unknown): string {
    return typeof value === 'bigint' || typeof value === 'number'
      ? String(value)
      : typeof value === 'string'
        ? value
        : '0';
  }

  private stringValue(value: unknown, fallback: unknown): string {
    return typeof value === 'string' && value.trim()
      ? value.trim()
      : String(fallback ?? '');
  }
}
