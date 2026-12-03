import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { PAYMENT_PROVIDER, PaymentProviderError } from './payment-provider.js';
import type {
  CreateRefundResult,
  PaymentProvider,
} from './payment-provider.js';
import { CreateRefundDto } from './dto/create-refund.dto.js';
import { resultRows } from './query-result.js';
import { FulfillmentInventoryClient } from '../checkout/fulfillment-inventory.client.js';

type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'CANCELLATION_PENDING'
  | 'PAID'
  | 'PROCESSING'
  | 'SHIPPED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

interface OrderRow {
  id: string;
  buyer_user_id: string;
  status: OrderStatus;
  payment_status: string;
  total_amount: string;
  currency_code: string;
  checkout_session_id: string | null;
}

interface PaymentRow {
  id: string;
  order_id: string;
  provider: string;
  provider_payment_id: string | null;
  attempt_number: number;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  amount: string;
  currency_code: string;
  payment_method: string | null;
  failure_code: string | null;
}

interface RefundRow {
  id: string;
  order_id: string;
  payment_id: string;
  provider_refund_id: string | null;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  currency_code: string;
  amount: string;
  reason_code: string;
  reason: string | null;
  failure_code: string | null;
  reconciliation_required: boolean;
}

interface RefundContext {
  order: OrderRow;
  payment: PaymentRow;
  refund: RefundRow;
  shouldCallProvider: boolean;
}

@Injectable()
export class OrderPaymentOperationsService {
  constructor(
    private readonly db: DataSource,
    @Inject(PAYMENT_PROVIDER)
    private readonly provider: PaymentProvider,
    private readonly fulfillment: FulfillmentInventoryClient,
  ) {}

  async confirmCashOnDelivery(
    userId: string,
    orderId: string,
    idempotencyKey: string,
  ) {
    this.validateIdempotencyKey(idempotencyKey);
    const result = await this.db.transaction(async (manager) => {
      const orderRows = (await manager.query(
        `SELECT id, buyer_user_id, status, payment_status, total_amount,
                currency_code, checkout_session_id, source_type, payment_method,
                address_snapshot, shipping_amount
         FROM commerce.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      )) as Array<
        OrderRow & {
          source_type: string;
          payment_method: string | null;
          address_snapshot: Record<string, unknown>;
          shipping_amount: string;
        }
      >;
      const order = orderRows[0];
      if (!order || order.buyer_user_id !== userId) {
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: 'Order was not found for this user.',
        });
      }
      if (order.payment_method !== 'CASH_ON_DELIVERY') {
        throw new ConflictException({
          code: 'PAYMENT_METHOD_NOT_SUPPORTED',
          message: 'This order does not use cash on delivery.',
        });
      }
      if (order.source_type === 'AUCTION') {
        throw new ConflictException({
          code: 'CASH_ON_DELIVERY_NOT_SUPPORTED_FOR_AUCTION',
          message: 'Cash on delivery is not supported for auction orders.',
        });
      }

      const existing = (await manager.query(
        `SELECT id, order_id, provider, provider_payment_id, attempt_number,
                status, currency_code, amount, payment_method, failure_code
         FROM commerce.payments
         WHERE idempotency_scope = $1 AND idempotency_key = $2
         FOR UPDATE`,
        [`ORDER_PAYMENT:${orderId}`, idempotencyKey],
      )) as Array<PaymentRow & { payment_method: string | null }>;
      const reusedKey = (await manager.query(
        `SELECT order_id, payment_method
         FROM commerce.payments
         WHERE idempotency_key = $1
         AND idempotency_scope <> $2
         LIMIT 1`,
        [idempotencyKey, `ORDER_PAYMENT:${orderId}`],
      )) as Array<{ order_id: string; payment_method: string | null }>;
      if (reusedKey[0]) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message:
            'Idempotency-Key was already used for another payment action.',
        });
      }
      if (existing[0]) {
        if (
          existing[0].order_id !== orderId ||
          existing[0].payment_method !== 'CASH_ON_DELIVERY'
        ) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message:
              'Idempotency-Key was already used for another payment action.',
          });
        }
        if (existing[0].status !== 'SUCCEEDED') {
          throw new ConflictException({
            code: 'PAYMENT_STATE_CONFLICT',
            message: 'This cash-on-delivery confirmation cannot be replayed.',
          });
        }
        return { payment: existing[0], duplicate: true };
      }

      const shipment =
        await this.fulfillment.getOrderShipmentProjection(orderId);
      if (order.payment_status === 'PAID' || order.status === 'PAID') {
        throw new ConflictException({
          code: 'ORDER_ALREADY_PAID',
          message: 'This order has already been paid.',
        });
      }
      if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
        throw new ConflictException({
          code: 'ORDER_PAYMENT_NOT_ALLOWED',
          message: 'This order cannot be paid.',
        });
      }
      const delivered = shipment.some((item) => item.status === 'DELIVERED');
      if (!shipment.length) {
        throw new ConflictException({
          code: 'SHIPMENT_REQUIRED',
          message: 'Cash-on-delivery payment requires a shipment.',
        });
      }
      if (!delivered) {
        throw new ConflictException({
          code: 'SHIPMENT_NOT_DELIVERED',
          message: 'Cash-on-delivery payment requires a delivered shipment.',
        });
      }

      const paymentId = randomUUID();
      const transactionRef = `cod-confirmation:${idempotencyKey}`;
      const paymentRows = resultRows<
        PaymentRow & { paid_at: Date | string | null }
      >(
        await manager.query(
          `INSERT INTO commerce.payments (
             id, order_id, provider, provider_payment_id, attempt_number,
             status, currency_code, amount, payment_method,
             idempotency_scope, idempotency_key, paid_at
           )
           VALUES ($1, $2, 'cod', $3, 1, 'SUCCEEDED', $4, $5, $6, $7, $8, NOW())
           RETURNING id, order_id, provider, provider_payment_id, attempt_number,
             status, currency_code, amount, payment_method, failure_code`,
          [
            paymentId,
            orderId,
            transactionRef,
            order.currency_code.trim(),
            order.total_amount,
            'CASH_ON_DELIVERY',
            `ORDER_PAYMENT:${orderId}`,
            idempotencyKey,
          ],
        ),
      );
      if (!paymentRows[0]) {
        throw new InternalServerErrorException({
          code: 'COD_PAYMENT_CREATE_FAILED',
          message: 'Cash-on-delivery payment could not be recorded.',
        });
      }
      await manager.query(
        `UPDATE commerce.orders
         SET status = 'PAID', payment_status = 'PAID', payment_method = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, 'CASH_ON_DELIVERY'],
      );
      await this.insertOrderHistory(
        manager,
        order,
        'PAID',
        'CASH_ON_DELIVERY_CONFIRMED',
      );
      const items = await manager.query(
        `SELECT sku_id AS "skuId", product_id AS "productId",
                seller_id AS "sellerId", quantity,
                line_total_amount AS "lineTotalAmount"
         FROM commerce.order_items WHERE order_id = $1`,
        [orderId],
      );
      const payload = {
        orderId,
        buyerId: order.buyer_user_id,
        items,
        shippingAddress: order.address_snapshot,
        shippingFee: String(order.shipping_amount ?? 0),
        amount: order.total_amount,
        currency: order.currency_code.trim(),
        paymentMethod: 'CASH_ON_DELIVERY',
        transactionRef,
        paidAt: new Date().toISOString(),
      };
      await manager.query(
        `INSERT INTO commerce.outbox_events (
           id, event_type, aggregate_type, aggregate_id, payload
         ) VALUES ($1, 'commerce.payment.succeeded', 'ORDER', $2, $3::jsonb)`,
        [
          randomUUID(),
          orderId,
          JSON.stringify({ ...payload, status: 'SUCCEEDED' }),
        ],
      );
      await manager.query(
        `INSERT INTO commerce.event_outbox (
           id, event_type, event_version, aggregate_id, payload
         ) VALUES ($1, 'OrderPaid', 1, $2, $3::jsonb)`,
        [randomUUID(), orderId, JSON.stringify(payload)],
      );
      return { payment: paymentRows[0], duplicate: false };
    });
    return {
      paymentId: result.payment.id,
      orderId,
      status: 'PAID',
      paymentMethod: 'CASH_ON_DELIVERY',
      transactionRef: result.payment.provider_payment_id,
      duplicate: result.duplicate,
    };
  }

  async cancelOrder(userId: string, orderId: string, idempotencyKey: string) {
    this.validateIdempotencyKey(idempotencyKey);
    const scope = `ORDER_CANCEL:${orderId}`;
    const result = await this.db.transaction(async (manager) => {
      const order = await this.lockOrder(manager, userId, orderId);
      if (order.status === 'CANCELLED') {
        return { response: { orderId, status: 'CANCELLED', refund: null } };
      }
      this.assertNotDispatched(order);

      if (
        order.status === 'PENDING_PAYMENT' &&
        ['UNPAID', 'PENDING', 'FAILED'].includes(order.payment_status)
      ) {
        await manager.query(
          `UPDATE commerce.orders
           SET status = 'CANCELLED', updated_at = NOW()
           WHERE id = $1`,
          [orderId],
        );
        await manager.query(
          `UPDATE commerce.payments
           SET status = 'CANCELLED', updated_at = NOW()
           WHERE order_id = $1 AND status IN ('PENDING', 'AUTHORIZED')`,
          [orderId],
        );
        await this.releasePromotion(manager, order.checkout_session_id);
        await this.cancelCheckout(manager, order);
        await this.insertOrderHistory(
          manager,
          order,
          'CANCELLED',
          'BUYER_CANCELLED',
        );
        await this.insertOrderOutbox(
          manager,
          'commerce.order.cancelled',
          order,
          { orderId, checkoutSessionId: order.checkout_session_id },
        );
        return {
          response: { orderId, status: 'CANCELLED', refund: null },
        };
      }

      const refundContext = await this.prepareRefund(
        manager,
        order,
        idempotencyKey,
        {
          reasonCode: 'ORDER_CANCELLED',
          reason: 'Buyer requested order cancellation.',
        },
        scope,
        true,
      );
      if (
        refundContext.refund.status !== 'FAILED' &&
        order.status !== 'CANCELLATION_PENDING'
      ) {
        await manager.query(
          `UPDATE commerce.orders
           SET status = 'CANCELLATION_PENDING', updated_at = NOW()
           WHERE id = $1`,
          [orderId],
        );
        await this.insertOrderHistory(
          manager,
          order,
          'CANCELLATION_PENDING',
          'BUYER_CANCELLATION_REQUESTED',
        );
        await this.insertOrderOutbox(
          manager,
          'commerce.order.cancellation_requested',
          order,
          {
            orderId,
            refundId: refundContext.refund.id,
            checkoutSessionId: order.checkout_session_id,
          },
        );
      }
      return {
        context: refundContext,
        response: {
          orderId,
          status:
            refundContext.refund.status === 'FAILED'
              ? order.status
              : 'CANCELLATION_PENDING',
          refund: this.toRefundResponse(refundContext.refund),
        },
      };
    });

    if (!result.context) return result.response;
    const refund = await this.submitRefund(result.context);
    return {
      ...result.response,
      status:
        refund.status === 'FAILED' &&
        result.response.status === 'CANCELLATION_PENDING'
          ? result.context.order.payment_status === 'PARTIALLY_REFUNDED'
            ? 'PARTIALLY_REFUNDED'
            : 'PAID'
          : result.response.status,
      refund,
      reconciliationRequired: refund.reconciliationRequired,
    };
  }

  async cancelOrderAsAdmin(
    actorId: string,
    orderId: string,
    idempotencyKey: string,
  ) {
    this.validateIdempotencyKey(idempotencyKey);
    const scope = `ADMIN_ORDER_CANCEL:${orderId}`;
    const result = await this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT id, buyer_user_id, status, payment_status, total_amount,
                currency_code, checkout_session_id
         FROM commerce.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      )) as OrderRow[];
      const order = rows[0];
      if (!order)
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: 'Order does not exist.',
        });
      if (order.status === 'CANCELLED')
        return { response: { orderId, status: 'CANCELLED', refund: null } };
      this.assertNotDispatched(order);
      if (
        order.status === 'PENDING_PAYMENT' &&
        ['UNPAID', 'PENDING', 'FAILED'].includes(order.payment_status)
      ) {
        await manager.query(
          `UPDATE commerce.orders SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1`,
          [orderId],
        );
        await this.insertOrderHistory(
          manager,
          order,
          'CANCELLED',
          'ADMIN_CANCELLED',
        );
        await this.insertOrderOutbox(
          manager,
          'commerce.order.cancelled',
          order,
          { orderId, actorId },
        );
        return { response: { orderId, status: 'CANCELLED', refund: null } };
      }
      const refundContext = await this.prepareRefund(
        manager,
        order,
        idempotencyKey,
        { reasonCode: 'ADMIN_CANCELLED', reason: 'Admin cancelled order.' },
        scope,
        true,
      );
      if (
        refundContext.refund.status !== 'FAILED' &&
        order.status !== 'CANCELLATION_PENDING'
      ) {
        await manager.query(
          `UPDATE commerce.orders SET status = 'CANCELLATION_PENDING', updated_at = NOW() WHERE id = $1`,
          [orderId],
        );
        await this.insertOrderHistory(
          manager,
          order,
          'CANCELLATION_PENDING',
          'ADMIN_CANCELLATION_REQUESTED',
        );
        await this.insertOrderOutbox(
          manager,
          'commerce.order.cancellation_requested',
          order,
          { orderId, refundId: refundContext.refund.id, actorId },
        );
      }
      return {
        context: refundContext,
        response: {
          orderId,
          status: 'CANCELLATION_PENDING',
          refund: this.toRefundResponse(refundContext.refund),
        },
      };
    });
    if (!result.context) return result.response;
    return {
      ...result.response,
      refund: await this.submitRefund(result.context),
    };
  }

  async requestRefundAsAdmin(
    actorId: string,
    orderId: string,
    idempotencyKey: string,
    dto: CreateRefundDto,
  ) {
    this.validateIdempotencyKey(idempotencyKey);
    const context = await this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT id, buyer_user_id, status, payment_status, total_amount, currency_code, checkout_session_id
         FROM commerce.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      )) as OrderRow[];
      const order = rows[0];
      if (!order)
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: 'Order does not exist.',
        });
      this.assertRefundableOrder(order);
      return this.prepareRefund(
        manager,
        order,
        idempotencyKey,
        dto,
        `ADMIN_ORDER_REFUND:${orderId}`,
        false,
      );
    });
    return { ...(await this.submitRefund(context)), actorId };
  }

  async requestRefund(
    userId: string,
    orderId: string,
    idempotencyKey: string,
    dto: CreateRefundDto,
  ) {
    this.validateIdempotencyKey(idempotencyKey);
    const context = await this.db.transaction(async (manager) => {
      const order = await this.lockOrder(manager, userId, orderId);
      this.assertRefundableOrder(order);
      return this.prepareRefund(
        manager,
        order,
        idempotencyKey,
        dto,
        `ORDER_REFUND:${orderId}`,
        false,
      );
    });
    const refund = await this.submitRefund(context);
    return {
      ...refund,
      reconciliationRequired: refund.reconciliationRequired,
    };
  }

  private async prepareRefund(
    manager: EntityManager,
    order: OrderRow,
    idempotencyKey: string,
    dto: CreateRefundDto,
    scope: string,
    cancellation: boolean,
  ): Promise<RefundContext> {
    const reasonCode = dto.reasonCode.trim().toUpperCase();
    const reason = dto.reason?.trim() || null;
    const existingRows = (await manager.query(
      `SELECT id, order_id, payment_id, provider_refund_id, status,
              currency_code, amount, reason_code, reason, failure_code,
              reconciliation_required
       FROM commerce.refunds
       WHERE idempotency_scope = $1 AND idempotency_key = $2
       FOR UPDATE`,
      [scope, idempotencyKey],
    )) as RefundRow[];
    const existing = existingRows[0];
    if (existing) {
      if (
        existing.order_id !== order.id ||
        existing.reason_code !== reasonCode ||
        existing.reason !== reason ||
        (dto.amount !== undefined && existing.amount !== dto.amount)
      ) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message:
            'This Idempotency-Key was already used for different refund details.',
        });
      }
      const payment = await this.getRefundPayment(manager, existing.payment_id);
      return {
        order,
        payment,
        refund: existing,
        shouldCallProvider: existing.status === 'PENDING',
      };
    }

    this.assertRefundableOrder(order);
    const payments = (await manager.query(
      `SELECT id, provider, provider_payment_id, amount, currency_code
       FROM commerce.payments
       WHERE order_id = $1 AND status = 'SUCCEEDED'
       ORDER BY attempt_number DESC
       LIMIT 1
       FOR UPDATE`,
      [order.id],
    )) as PaymentRow[];
    const payment = payments[0];
    if (!payment?.provider_payment_id) {
      throw new ConflictException({
        code: 'SUCCESSFUL_PAYMENT_NOT_FOUND',
        message: 'A provider-confirmed payment is required before refunding.',
      });
    }

    const refundRows = (await manager.query(
      `SELECT COALESCE(SUM(amount), 0)::text AS reserved_amount
       FROM commerce.refunds
       WHERE order_id = $1 AND status IN ('PENDING', 'SUCCEEDED')`,
      [order.id],
    )) as Array<{ reserved_amount: string }>;
    const refundable =
      BigInt(order.total_amount) - BigInt(refundRows[0].reserved_amount);
    const amount = dto.amount ?? refundable.toString();
    if (!/^[1-9]\d*$/.test(amount) || BigInt(amount) > refundable) {
      throw new ConflictException({
        code: 'REFUND_AMOUNT_EXCEEDS_BALANCE',
        message:
          'The requested amount exceeds the remaining refundable balance.',
        details: {
          refundableAmount: refundable > 0n ? refundable.toString() : '0',
        },
      });
    }
    const refundId = randomUUID();
    const rows = (await manager.query(
      `INSERT INTO commerce.refunds (
         id, order_id, payment_id, status, currency_code, amount, reason_code,
         reason, idempotency_scope, idempotency_key
       )
       VALUES ($1, $2, $3, 'PENDING', $4, $5, $6, $7, $8, $9)
       RETURNING id, order_id, payment_id, provider_refund_id, status,
         currency_code, amount, reason_code, reason, failure_code,
         reconciliation_required`,
      [
        refundId,
        order.id,
        payment.id,
        order.currency_code,
        amount,
        cancellation ? 'ORDER_CANCELLED' : reasonCode,
        reason,
        scope,
        idempotencyKey,
      ],
    )) as RefundRow[];
    if (!rows[0]) {
      throw new InternalServerErrorException({
        code: 'REFUND_REQUEST_CREATE_FAILED',
        message: 'The refund request could not be created.',
      });
    }
    await manager.query(
      `INSERT INTO commerce.outbox_events (
         id, event_type, aggregate_type, aggregate_id, payload
       )
       VALUES ($1, 'commerce.refund.requested', 'ORDER', $2, $3::jsonb)`,
      [
        randomUUID(),
        order.id,
        JSON.stringify({
          orderId: order.id,
          paymentId: payment.id,
          refundId,
          amount,
          currencyCode: order.currency_code,
          reasonCode: cancellation ? 'ORDER_CANCELLED' : reasonCode,
        }),
      ],
    );
    return { order, payment, refund: rows[0], shouldCallProvider: true };
  }

  private async submitRefund(context: RefundContext) {
    if (!context.shouldCallProvider || context.refund.status !== 'PENDING') {
      return this.toRefundResponse(context.refund);
    }
    if (!context.payment.provider_payment_id) {
      throw new ConflictException({
        code: 'SUCCESSFUL_PAYMENT_NOT_FOUND',
        message: 'A provider-confirmed payment is required before refunding.',
      });
    }

    try {
      const result = await this.provider.createRefund({
        refundId: context.refund.id,
        paymentId: context.payment.id,
        providerPaymentReference: context.payment.provider_payment_id,
        orderId: context.order.id,
        amount: context.refund.amount,
        currencyCode: context.refund.currency_code.trim(),
        reasonCode: context.refund.reason_code,
        idempotencyKey: context.refund.id,
      });
      this.validateRefundResult(result);
      const persist = async (manager: EntityManager) => {
        const rows = resultRows<RefundRow>(
          await manager.query(
            `UPDATE commerce.refunds
             SET provider_refund_id = $2, status = $3, failure_code = $4,
                 completed_at = CASE WHEN $5::boolean THEN NOW() ELSE NULL END,
                 reconciliation_required = FALSE, updated_at = NOW()
             WHERE id = $1
             RETURNING id, order_id, payment_id, provider_refund_id, status,
               currency_code, amount, reason_code, failure_code,
               reconciliation_required`,
            [
              context.refund.id,
              result.providerRefundReference ?? null,
              result.status,
              result.failureCode ?? null,
              result.status === 'FAILED',
            ],
          ),
        );
        if (!rows[0]) {
          throw new InternalServerErrorException({
            code: 'REFUND_RESULT_PERSIST_FAILED',
            message: 'The provider refund result could not be stored.',
          });
        }
        if (result.status === 'FAILED') {
          await this.recordFailedCancellation(
            manager,
            context,
            result.failureCode,
          );
          await manager.query(
            `INSERT INTO commerce.outbox_events (
               id, event_type, aggregate_type, aggregate_id, payload
             )
             VALUES ($1, 'commerce.refund.failed', 'ORDER', $2, $3::jsonb)`,
            [
              randomUUID(),
              context.order.id,
              JSON.stringify({
                orderId: context.order.id,
                paymentId: context.payment.id,
                refundId: context.refund.id,
                status: 'FAILED',
                reasonCode: context.refund.reason_code,
                failureCode: result.failureCode,
              }),
            ],
          );
        }
        await this.resolveRefundReconciliation(manager, context);
        return rows[0];
      };
      const row = await this.db.transaction(persist);
      if (!row) {
        throw new InternalServerErrorException({
          code: 'REFUND_RESULT_PERSIST_FAILED',
          message: 'The provider refund result could not be stored.',
        });
      }
      return this.toRefundResponse(row);
    } catch (error) {
      if (!(error instanceof PaymentProviderError)) throw error;
      await this.db.transaction(async (manager) => {
        await manager.query(
          `UPDATE commerce.refunds
           SET reconciliation_required = TRUE, failure_code = $2,
               updated_at = NOW()
           WHERE id = $1 AND status = 'PENDING'`,
          [context.refund.id, error.code],
        );
        await this.createReconciliation(manager, {
          provider: context.payment.provider,
          sourceType: 'REFUND_REQUEST',
          sourceKey: context.refund.id,
          orderId: context.order.id,
          paymentId: context.payment.id,
          refundId: context.refund.id,
          reasonCode: error.code,
          details: {
            amount: context.refund.amount,
            currencyCode: context.refund.currency_code.trim(),
          },
        });
      });
      return {
        ...this.toRefundResponse({
          ...context.refund,
          failure_code: error.code,
          reconciliation_required: true,
        }),
        reconciliationRequired: true,
      };
    }
  }

  private validateRefundResult(result: CreateRefundResult): void {
    if (
      result.status === 'PENDING' &&
      !result.providerRefundReference?.trim()
    ) {
      throw new InternalServerErrorException({
        code: 'PAYMENT_PROVIDER_RESPONSE_INVALID',
        message: 'The provider returned no refund reference.',
      });
    }
    if (
      result.status === 'FAILED' &&
      (!result.failureCode || !/^[A-Z0-9_]{1,128}$/.test(result.failureCode))
    ) {
      throw new InternalServerErrorException({
        code: 'PAYMENT_PROVIDER_RESPONSE_INVALID',
        message: 'The provider returned an invalid refund failure code.',
      });
    }
  }

  private async lockOrder(
    manager: EntityManager,
    userId: string,
    orderId: string,
  ): Promise<OrderRow> {
    const rows = (await manager.query(
      `SELECT id, buyer_user_id, status, payment_status, total_amount,
              currency_code, checkout_session_id
       FROM commerce.orders WHERE id = $1 FOR UPDATE`,
      [orderId],
    )) as OrderRow[];
    const order = rows[0];
    if (!order || order.buyer_user_id !== userId) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order was not found for this user.',
      });
    }
    return order;
  }

  private async getRefundPayment(
    manager: EntityManager,
    paymentId: string,
  ): Promise<PaymentRow> {
    const rows = (await manager.query(
      `SELECT id, provider, provider_payment_id, amount, currency_code
       FROM commerce.payments WHERE id = $1 FOR UPDATE`,
      [paymentId],
    )) as PaymentRow[];
    if (!rows[0]) {
      throw new ConflictException({
        code: 'REFUND_PAYMENT_NOT_FOUND',
        message: 'The payment linked to this refund is unavailable.',
      });
    }
    return rows[0];
  }

  private assertNotDispatched(order: OrderRow): void {
    if (
      ![
        'PENDING_PAYMENT',
        'CANCELLATION_PENDING',
        'PAID',
        'PARTIALLY_REFUNDED',
      ].includes(order.status)
    ) {
      throw new ConflictException({
        code: 'ORDER_CANCELLATION_NOT_ALLOWED',
        message:
          'This order has entered fulfillment and cannot use normal cancellation.',
      });
    }
  }

  private assertRefundableOrder(order: OrderRow): void {
    if (
      !['PAID', 'CANCELLATION_PENDING', 'PARTIALLY_REFUNDED'].includes(
        order.status,
      ) ||
      !['PAID', 'PARTIALLY_REFUNDED'].includes(order.payment_status)
    ) {
      throw new ConflictException({
        code: 'ORDER_NOT_REFUNDABLE',
        message: 'Only a paid, undispatched order can be refunded.',
      });
    }
  }

  private validateIdempotencyKey(key: string): void {
    if (key.trim().length === 0 || key.length > 255) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        message: 'Idempotency-Key must contain 1 to 255 characters.',
      });
    }
  }

  private async releasePromotion(
    manager: EntityManager,
    checkoutSessionId: string | null,
  ): Promise<void> {
    if (!checkoutSessionId) return;
    await manager.query(
      `UPDATE commerce.promotion_redemptions
       SET status = 'RELEASED', released_at = NOW()
       WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
      [checkoutSessionId],
    );
  }

  private async cancelCheckout(
    manager: EntityManager,
    order: OrderRow,
  ): Promise<void> {
    if (!order.checkout_session_id) return;
    const rows = resultRows<{ inventory_reservation_id: string | null }>(
      await manager.query(
        `UPDATE commerce.checkout_sessions
         SET status = 'CANCELLED', updated_at = NOW()
         WHERE id = $1 AND status IN ('OPEN', 'ORDER_CREATED')
         RETURNING inventory_reservation_id`,
        [order.checkout_session_id],
      ),
    );
    const reservationId = rows[0]?.inventory_reservation_id;
    if (reservationId) {
      await manager.query(
        `INSERT INTO commerce.outbox_events (
           id, event_type, aggregate_type, aggregate_id, payload
         )
         VALUES ($1, 'InventoryReleaseRequested',
                 'ORDER', $2, $3::jsonb)`,
        [
          randomUUID(),
          order.id,
          JSON.stringify({
            orderId: order.id,
            checkoutSessionId: order.checkout_session_id,
            reservationId,
          }),
        ],
      );
    }
  }

  private async insertOrderHistory(
    manager: EntityManager,
    order: OrderRow,
    newStatus: string,
    reasonCode: string,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO commerce.order_status_history (
         id, order_id, previous_status, new_status, reason_code, metadata
       )
       VALUES ($1, $2, $3, $4, $5, '{}'::jsonb)`,
      [randomUUID(), order.id, order.status, newStatus, reasonCode],
    );
  }

  private async insertOrderOutbox(
    manager: EntityManager,
    eventType: string,
    order: OrderRow,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO commerce.outbox_events (
         id, event_type, aggregate_type, aggregate_id, payload
       )
       VALUES ($1, $2, 'ORDER', $3, $4::jsonb)`,
      [randomUUID(), eventType, order.id, JSON.stringify(payload)],
    );
  }

  private async createReconciliation(
    manager: EntityManager,
    input: {
      provider: string;
      sourceType: 'REFUND_REQUEST';
      sourceKey: string;
      orderId: string;
      paymentId: string;
      refundId: string;
      reasonCode: string;
      details: Record<string, unknown>;
    },
  ): Promise<void> {
    await manager.query(
      `INSERT INTO commerce.payment_reconciliations (
         id, provider, source_type, source_key, order_id, payment_id,
         refund_id, reason_code, details
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       ON CONFLICT (provider, source_type, source_key) DO NOTHING`,
      [
        randomUUID(),
        input.provider,
        input.sourceType,
        input.sourceKey,
        input.orderId,
        input.paymentId,
        input.refundId,
        input.reasonCode,
        JSON.stringify(input.details),
      ],
    );
    await manager.query(
      `INSERT INTO commerce.outbox_events (
         id, event_type, aggregate_type, aggregate_id, payload
       )
       VALUES ($1, 'commerce.payment.reconciliation_required',
               'ORDER', $2, $3::jsonb)`,
      [
        randomUUID(),
        input.orderId,
        JSON.stringify({
          orderId: input.orderId,
          paymentId: input.paymentId,
          refundId: input.refundId,
          reasonCode: input.reasonCode,
        }),
      ],
    );
  }

  private async resolveRefundReconciliation(
    manager: EntityManager,
    context: RefundContext,
  ): Promise<void> {
    const rows = resultRows<{ id: string }>(
      await manager.query(
        `UPDATE commerce.payment_reconciliations
         SET status = 'RESOLVED', resolved_at = NOW()
         WHERE provider = $1 AND source_type = 'REFUND_REQUEST'
           AND source_key = $2 AND status = 'OPEN'
         RETURNING id`,
        [context.payment.provider, context.refund.id],
      ),
    );
    if (rows.length === 0) return;
    await manager.query(
      `INSERT INTO commerce.outbox_events (
         id, event_type, aggregate_type, aggregate_id, payload
       )
       VALUES ($1, 'commerce.payment.reconciliation_resolved',
               'ORDER', $2, $3::jsonb)`,
      [
        randomUUID(),
        context.order.id,
        JSON.stringify({
          orderId: context.order.id,
          paymentId: context.payment.id,
          refundId: context.refund.id,
        }),
      ],
    );
  }

  private async recordFailedCancellation(
    manager: EntityManager,
    context: RefundContext,
    failureCode?: string,
  ): Promise<void> {
    if (context.refund.reason_code !== 'ORDER_CANCELLED') return;
    const rows = (await manager.query(
      `SELECT id, status, payment_status
       FROM commerce.orders WHERE id = $1 FOR UPDATE`,
      [context.order.id],
    )) as Array<{
      id: string;
      status: OrderStatus;
      payment_status: string;
    }>;
    const order = rows[0];
    if (!order || order.status !== 'CANCELLATION_PENDING') return;
    const refundTotals = (await manager.query(
      `SELECT COALESCE(SUM(amount), 0)::text AS refunded_amount
       FROM commerce.refunds
       WHERE order_id = $1 AND status = 'SUCCEEDED'`,
      [order.id],
    )) as Array<{ refunded_amount: string }>;
    const hasPreviousRefunds = BigInt(refundTotals[0].refunded_amount) > 0n;
    const nextStatus = hasPreviousRefunds ? 'PARTIALLY_REFUNDED' : 'PAID';
    const nextPaymentStatus = hasPreviousRefunds
      ? 'PARTIALLY_REFUNDED'
      : 'PAID';
    await manager.query(
      `UPDATE commerce.orders
       SET status = $2, payment_status = $3, updated_at = NOW()
       WHERE id = $1`,
      [order.id, nextStatus, nextPaymentStatus],
    );
    await manager.query(
      `INSERT INTO commerce.order_status_history (
         id, order_id, previous_status, new_status, reason_code, metadata
       )
       VALUES ($1, $2, 'CANCELLATION_PENDING', $4, 'REFUND_FAILED', $3::jsonb)`,
      [
        randomUUID(),
        order.id,
        JSON.stringify({
          refundId: context.refund.id,
          failureCode: failureCode ?? null,
        }),
        nextStatus,
      ],
    );
  }

  private toRefundResponse(refund: RefundRow) {
    return {
      refundId: refund.id,
      orderId: refund.order_id,
      status: refund.status,
      providerRefundReference: refund.provider_refund_id,
      amount: refund.amount,
      currencyCode: refund.currency_code.trim(),
      reasonCode: refund.reason_code,
      failureCode: refund.failure_code,
      reconciliationRequired: refund.reconciliation_required,
    };
  }
}
