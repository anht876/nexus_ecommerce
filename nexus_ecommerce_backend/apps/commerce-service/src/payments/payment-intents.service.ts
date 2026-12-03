import {
  BadRequestException,
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { PAYMENT_PROVIDER, PaymentProviderError } from './payment-provider.js';
import type {
  MaskedPaymentMetadata,
  PaymentProvider,
} from './payment-provider.js';
import { CompleteMockPaymentDto } from './dto/complete-mock-payment.dto.js';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto.js';
import { resultRows } from './query-result.js';
import type { PaymentWebhookService } from './payment-webhook.service.js';

interface OrderRow {
  id: string;
  buyer_user_id: string;
  status: string;
  payment_status: string;
  currency_code: string;
  total_amount: string;
  is_payment_expired: boolean;
}

interface PaymentRow {
  id: string;
  order_id: string;
  provider: string;
  provider_payment_id: string | null;
  attempt_number: number;
  status: 'PENDING' | 'AUTHORIZED' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  currency_code: string;
  amount: string;
  payment_method: string;
  failure_code: string | null;
  provider_metadata: Record<string, unknown> | string;
}

interface IntentContext {
  payment: PaymentRow;
  order: OrderRow;
  shouldCallProvider: boolean;
}

@Injectable()
export class PaymentIntentsService {
  constructor(
    private readonly db: DataSource,
    @Inject(PAYMENT_PROVIDER)
    private readonly provider: PaymentProvider,
    @Optional()
    private readonly paymentWebhook?: PaymentWebhookService,
  ) {}

  async createIntent(
    userId: string,
    orderId: string,
    idempotencyKey: string,
    dto: CreatePaymentIntentDto,
  ) {
    if (idempotencyKey.trim().length === 0 || idempotencyKey.length > 255) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        message: 'Idempotency-Key must contain 1 to 255 characters.',
      });
    }

    const paymentMethod = dto.paymentMethod;
    const scope = `ORDER_PAYMENT:${orderId}`;
    let context: IntentContext;
    try {
      context = await this.db.transaction((manager) =>
        this.prepareIntent(
          manager,
          userId,
          orderId,
          scope,
          idempotencyKey,
          paymentMethod,
        ),
      );
    } catch (err) {
      console.error('PAYMENT_INTENT_PREPARE_ERROR:', err);
      throw err;
    }

    if (!context.shouldCallProvider) return this.toResponse(context.payment);

    try {
      const result = await this.provider.createIntent({
        paymentId: context.payment.id,
        orderId,
        amount: context.payment.amount,
        currencyCode: context.payment.currency_code.trim(),
        paymentMethod,
        idempotencyKey: context.payment.id,
      });
      const metadata = this.normalizeMetadata(result.maskedMetadata);
      const failureCode =
        result.status === 'FAILED'
          ? this.normalizeFailureCode(result.failureCode)
          : null;
      if (result.status === 'PENDING' && !result.providerReference?.trim()) {
        throw new InternalServerErrorException({
          code: 'PAYMENT_PROVIDER_RESPONSE_INVALID',
          message: 'The payment provider returned no payment reference.',
        });
      }
      if (
        this.isPayosProvider(this.provider.name) &&
        result.status === 'PENDING' &&
        !result.maskedMetadata?.paymentUrl?.trim()
      ) {
        throw new InternalServerErrorException({
          code: 'PAYMENT_PROVIDER_RESPONSE_INVALID',
          message: 'The payment provider returned no checkout URL.',
        });
      }

      const rows = await this.db.transaction(async (manager) => {
        const updated = resultRows<PaymentRow>(
          await manager.query(
            `UPDATE commerce.payments
             SET provider_payment_id = $2,
                 status = $3,
                 failure_code = $4,
                 provider_metadata = $5::jsonb,
                 updated_at = NOW()
             WHERE id = $1
             RETURNING id, order_id, provider, provider_payment_id,
               attempt_number, status, currency_code, amount, payment_method,
               failure_code, provider_metadata`,
            [
              context.payment.id,
              result.providerReference ?? null,
              result.status,
              failureCode,
              JSON.stringify(metadata),
            ],
          ),
        );
        await this.resolveReconciliation(manager, context.payment);
        return updated;
      });
      if (!rows[0]) {
        throw new InternalServerErrorException({
          code: 'PAYMENT_INTENT_PERSIST_FAILED',
          message: 'The payment intent result could not be stored.',
        });
      }
      return this.toResponse(rows[0]);
    } catch (error) {
      console.error('PAYMENT_INTENT_PROVIDER_OR_DB_ERROR:', error);
      if (!(error instanceof PaymentProviderError)) throw error;
      const rows = await this.db.transaction(async (manager) => {
        const updated = resultRows<PaymentRow>(
          await manager.query(
            `UPDATE commerce.payments
             SET status = 'PENDING', failure_code = $2, updated_at = NOW()
             WHERE id = $1
             RETURNING id, order_id, provider, provider_payment_id,
               attempt_number, status, currency_code, amount, payment_method,
               failure_code, provider_metadata`,
            [context.payment.id, error.code],
          ),
        );
        await manager.query(
          `INSERT INTO commerce.payment_reconciliations (
             id, provider, source_type, source_key, order_id, payment_id,
             reason_code, details
           )
           VALUES ($1, $2, 'PAYMENT_INTENT', $3, $4, $5, $6, $7::jsonb)
           ON CONFLICT (provider, source_type, source_key) DO UPDATE
           SET reason_code = EXCLUDED.reason_code, status = 'OPEN',
               resolved_at = NULL`,
          [
            randomUUID(),
            context.payment.provider,
            context.payment.id,
            orderId,
            context.payment.id,
            error.code,
            JSON.stringify({
              amount: context.payment.amount,
              currencyCode: context.payment.currency_code.trim(),
            }),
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
            orderId,
            JSON.stringify({
              orderId,
              paymentId: context.payment.id,
              reasonCode: error.code,
            }),
          ],
        );
        return updated;
      });
      if (!rows[0]) {
        throw new InternalServerErrorException({
          code: 'PAYMENT_INTENT_PERSIST_FAILED',
          message: 'The payment intent result could not be stored.',
        });
      }

      return this.toResponse(rows[0]);
    }
  }

  async getOrderPaymentStatus(userId: string, orderId: string) {
    const localStatus = await this.readOrderPaymentStatus(userId, orderId);
    const provider = localStatus.provider.trim().toLowerCase();
    const orderCode = this.toOptionalPayosOrderCode(
      localStatus.providerReference,
    );

    if (
      provider === 'payos' &&
      ['PENDING', 'AUTHORIZED'].includes(localStatus.status) &&
      localStatus.paymentStatus !== 'PAID' &&
      orderCode !== null &&
      this.provider.getPaymentLink
    ) {
      try {
        const link = await this.withTimeout(
          this.provider.getPaymentLink(orderCode),
          3000,
        );
        if (
          link.orderCode === orderCode &&
          link.amount === Number(localStatus.amount) &&
          link.status === 'PAID'
        ) {
          if (this.paymentWebhook) {
            await this.paymentWebhook.reconcilePayosPayment(
              orderId,
              localStatus.paymentId ?? '',
              orderCode,
              localStatus.amount,
              localStatus.currencyCode,
            );
          } else {
            await this.applyPayosPaymentSuccess(
              orderId,
              localStatus.paymentId,
              orderCode,
              localStatus.amount,
              localStatus.currencyCode,
            );
          }
          return this.readOrderPaymentStatus(userId, orderId);
        }
      } catch {
        // Provider lookup is a best-effort reconciliation. Keep local status.
      }
    }

    return localStatus;
  }

  private async readOrderPaymentStatus(userId: string, orderId: string) {
    const orderRows = (await this.db.query(
      `SELECT id, buyer_user_id, status, payment_status, currency_code,
              total_amount, payment_deadline
       FROM commerce.orders
       WHERE id = $1`,
      [orderId],
    )) as Array<{
      id: string;
      buyer_user_id: string;
      status: string;
      payment_status: string;
      currency_code: string;
      total_amount: string;
      payment_deadline: Date | string | null;
    }>;
    const order = orderRows[0];
    if (!order || order.buyer_user_id !== userId) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order was not found for this user.',
      });
    }

    const paymentRows = (await this.db.query(
      `SELECT id, order_id, provider, provider_payment_id, attempt_number,
              status, currency_code, amount, payment_method, failure_code,
              provider_metadata, paid_at
       FROM commerce.payments
       WHERE order_id = $1
       ORDER BY attempt_number DESC, created_at DESC
       LIMIT 1`,
      [orderId],
    )) as Array<PaymentRow & { paid_at?: Date | string | null }>;
    const latest = paymentRows[0];
    const metadata = latest
      ? typeof latest.provider_metadata === 'string'
        ? (JSON.parse(latest.provider_metadata) as Record<string, unknown>)
        : latest.provider_metadata
      : {};

    return {
      orderId: order.id,
      paymentId: latest?.id ?? null,
      provider: latest?.provider ?? this.provider.name,
      providerReference: latest?.provider_payment_id ?? null,
      paymentMethod: latest?.payment_method ?? null,
      attemptNumber: latest ? Number(latest.attempt_number) : null,
      status: latest?.status ?? order.payment_status,
      orderStatus: order.status,
      paymentStatus: order.payment_status,
      amount: latest?.amount ?? order.total_amount,
      currencyCode: (latest?.currency_code ?? order.currency_code).trim(),
      failureCode: latest?.failure_code ?? null,
      maskedMetadata: metadata,
      paymentDeadline: order.payment_deadline ?? null,
      paidAt: latest?.paid_at ?? null,
    };
  }

  private async applyPayosPaymentSuccess(
    orderId: string,
    paymentId: string | null,
    orderCode: number,
    expectedAmount: string,
    expectedCurrency: string,
  ): Promise<void> {
    if (!paymentId) return;
    await this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT p.id, p.order_id, p.provider, p.provider_payment_id,
                p.status, p.amount, p.currency_code, p.payment_method,
                p.attempt_number, p.paid_at, o.status AS order_status,
                o.payment_status AS order_payment_status,
                o.currency_code AS order_currency_code,
                o.total_amount, o.checkout_session_id,
                o.buyer_user_id, o.address_snapshot, o.shipping_amount
         FROM commerce.payments p
         JOIN commerce.orders o ON o.id = p.order_id
         WHERE p.id = $1 AND p.order_id = $2
         FOR UPDATE OF p, o`,
        [paymentId, orderId],
      )) as Array<{
        id: string;
        order_id: string;
        provider: string;
        provider_payment_id: string | null;
        status: string;
        amount: string;
        currency_code: string;
        payment_method: string;
        attempt_number: number;
        paid_at: Date | string | null;
        order_status: string;
        order_payment_status: string;
        order_currency_code: string;
        total_amount: string;
        checkout_session_id: string | null;
        buyer_user_id: string;
        address_snapshot: Record<string, unknown> | null;
        shipping_amount: string | null;
      }>;
      const payment = rows[0];
      if (
        !payment ||
        payment.provider.toLowerCase() !== 'payos' ||
        payment.provider_payment_id !== String(orderCode) ||
        payment.amount !== expectedAmount ||
        payment.currency_code.trim() !== expectedCurrency.trim() ||
        payment.amount !== payment.total_amount ||
        payment.currency_code.trim() !== payment.order_currency_code.trim() ||
        payment.order_payment_status === 'PAID'
      ) {
        return;
      }
      if (
        !['PENDING', 'AUTHORIZED'].includes(payment.status) ||
        payment.order_status !== 'PENDING_PAYMENT'
      ) {
        return;
      }

      await manager.query(
        `UPDATE commerce.payments
         SET status = 'SUCCEEDED', failure_code = NULL,
             failure_message = NULL, paid_at = COALESCE(paid_at, NOW()),
             updated_at = NOW()
         WHERE id = $1`,
        [payment.id],
      );
      await manager.query(
        `UPDATE commerce.orders
         SET status = 'PAID', payment_status = 'PAID', updated_at = NOW()
         WHERE id = $1 AND payment_status <> 'PAID'`,
        [payment.order_id],
      );
      await this.releasePaymentPromotionAndCommitInventory(manager, payment);
      const paymentItems = await manager.query(
        `SELECT sku_id AS "skuId", product_id AS "productId",
                seller_id AS "sellerId", quantity,
                line_total_amount AS "lineTotalAmount"
         FROM commerce.order_items
         WHERE order_id = $1`,
        [payment.order_id],
      );
      await manager.query(
        `INSERT INTO commerce.order_status_history (
           id, order_id, previous_status, new_status, reason_code, metadata
         )
         SELECT $1, $2, $3, 'PAID', 'PAYMENT_SUCCEEDED', $4::jsonb
         WHERE NOT EXISTS (
           SELECT 1 FROM commerce.order_status_history
           WHERE order_id = $2 AND reason_code = 'PAYMENT_SUCCEEDED'
         )`,
        [
          randomUUID(),
          payment.order_id,
          payment.order_status,
          JSON.stringify({ paymentId: payment.id, provider: payment.provider }),
        ],
      );
      await manager.query(
        `INSERT INTO commerce.outbox_events (
           id, event_type, aggregate_type, aggregate_id, payload
         )
         SELECT $1, 'commerce.payment.succeeded', 'ORDER', $2, $3::jsonb
         WHERE NOT EXISTS (
           SELECT 1 FROM commerce.outbox_events
           WHERE event_type = 'commerce.payment.succeeded'
             AND aggregate_id = $2
         )`,
        [
          randomUUID(),
          payment.order_id,
          JSON.stringify({
            eventId: `payos-poll:${payment.id}`,
            paymentId: payment.id,
            orderId: payment.order_id,
            checkoutSessionId: payment.checkout_session_id,
            provider: payment.provider,
            status: 'SUCCEEDED',
            amount: payment.amount,
            currencyCode: payment.currency_code.trim(),
            items: paymentItems,
          }),
        ],
      );
      await manager.query(
        `INSERT INTO commerce.event_outbox (
           id, event_type, event_version, aggregate_id, payload
         )
         SELECT $1, 'OrderPaid', 1, $2, $3::jsonb
         WHERE NOT EXISTS (
           SELECT 1 FROM commerce.event_outbox
           WHERE event_type = 'OrderPaid' AND aggregate_id = $2
         )`,
        [
          randomUUID(),
          payment.order_id,
          JSON.stringify({
            orderId: payment.order_id,
            buyerId: payment.buyer_user_id,
            items: paymentItems,
            shippingAddress: payment.address_snapshot ?? {},
            shippingFee: payment.shipping_amount ?? '0',
            amount: payment.amount,
            currency: payment.currency_code.trim(),
            paymentMethod: payment.payment_method ?? payment.provider,
            transactionRef: payment.provider_payment_id,
            paidAt: new Date().toISOString(),
          }),
        ],
      );
    });
  }

  private async releasePaymentPromotionAndCommitInventory(
    manager: EntityManager,
    payment: {
      order_id: string;
      checkout_session_id: string | null;
    },
  ): Promise<void> {
    if (!payment.checkout_session_id) return;
    await manager.query(
      `UPDATE commerce.promotion_redemptions
       SET status = 'COMMITTED', order_id = $2,
           committed_at = NOW(), redeemed_at = NOW()
       WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
      [payment.checkout_session_id, payment.order_id],
    );
    const reservations = resultRows<{
      inventory_reservation_id: string | null;
    }>(
      await manager.query(
        `UPDATE commerce.checkout_sessions
         SET status = 'ORDER_CREATED', updated_at = NOW()
         WHERE id = $1 AND status = 'OPEN'
         RETURNING inventory_reservation_id`,
        [payment.checkout_session_id],
      ),
    );
    const reservationId = reservations[0]?.inventory_reservation_id;
    if (reservationId) {
      await manager.query(
        `INSERT INTO commerce.outbox_events (
           id, event_type, aggregate_type, aggregate_id, payload
         ) VALUES ($1, 'InventoryCommitRequested', 'ORDER', $2, $3::jsonb)`,
        [
          randomUUID(),
          payment.order_id,
          JSON.stringify({
            orderId: payment.order_id,
            checkoutSessionId: payment.checkout_session_id,
            reservationId,
          }),
        ],
      );
    }
  }

  private toOptionalPayosOrderCode(value: string | null): number | null {
    if (!value || !/^\d+$/.test(value)) return null;
    const orderCode = Number(value);
    return Number.isSafeInteger(orderCode) && orderCode > 0 ? orderCode : null;
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('PAYOS_LOOKUP_TIMEOUT')),
            timeoutMs,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async getPayosPaymentLinkStatus(userId: string, orderCodeInput: string) {
    const orderCode = this.toPayosOrderCode(orderCodeInput);
    if (
      !this.isPayosProvider(this.provider.name) ||
      !this.provider.getPaymentLink
    ) {
      throw new ConflictException({
        code: 'PAYMENT_PROVIDER_NOT_ACTIVE',
        message: 'PayOS payment-link lookup is not available.',
      });
    }

    const rows = (await this.db.query(
      `SELECT p.order_id, p.amount, p.status, o.buyer_user_id
       FROM commerce.payments p
       INNER JOIN commerce.orders o ON o.id = p.order_id
       WHERE LOWER(p.provider) = 'payos' AND p.provider_payment_id = $1`,
      [String(orderCode)],
    )) as Array<{
      order_id: string;
      amount: string;
      status: string;
      buyer_user_id: string;
    }>;
    const payment = rows[0];
    if (!payment || payment.buyer_user_id !== userId) {
      throw new NotFoundException({
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment was not found for this user.',
      });
    }

    const link = await this.provider.getPaymentLink(orderCode);
    if (
      link.orderCode !== orderCode ||
      link.amount !== Number(payment.amount)
    ) {
      throw new BadGatewayException({
        code: 'PAYMENT_PROVIDER_RESPONSE_INVALID',
        message:
          'PayOS returned a payment link that does not match this order.',
      });
    }
    return {
      orderId: payment.order_id,
      orderCode: link.orderCode,
      status: link.status,
      localStatus: payment.status,
      amount: link.amount,
      amountPaid: link.amountPaid,
      amountRemaining: link.amountRemaining,
      createdAt: link.createdAt,
    };
  }

  async cancelPayosPaymentLink(
    userId: string,
    orderCodeInput: string,
    reason?: string,
  ) {
    const orderCode = this.toPayosOrderCode(orderCodeInput);
    if (
      !this.isPayosProvider(this.provider.name) ||
      !this.provider.cancelPaymentLink
    ) {
      throw new ConflictException({
        code: 'PAYMENT_PROVIDER_NOT_ACTIVE',
        message: 'PayOS payment-link cancellation is not available.',
      });
    }

    const rows = (await this.db.query(
      `SELECT p.id, p.order_id, p.status, o.buyer_user_id
       FROM commerce.payments p
       INNER JOIN commerce.orders o ON o.id = p.order_id
       WHERE LOWER(p.provider) = 'payos' AND p.provider_payment_id = $1`,
      [String(orderCode)],
    )) as Array<{
      id: string;
      order_id: string;
      status: PaymentRow['status'];
      buyer_user_id: string;
    }>;
    const payment = rows[0];
    if (!payment || payment.buyer_user_id !== userId) {
      throw new NotFoundException({
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment was not found for this user.',
      });
    }
    if (payment.status === 'CANCELLED') {
      return {
        paymentId: payment.id,
        orderId: payment.order_id,
        orderCode,
        status: 'CANCELLED',
        duplicate: true,
      };
    }
    if (payment.status !== 'PENDING') {
      throw new ConflictException({
        code: 'PAYMENT_NOT_CANCELLABLE',
        message: 'Only a pending PayOS payment link can be cancelled.',
      });
    }

    const providerLink = this.provider.getPaymentLink
      ? await this.provider.getPaymentLink(orderCode)
      : null;
    if (providerLink?.status !== 'CANCELLED') {
      const result = await this.provider.cancelPaymentLink(orderCode, reason);
      if (result.orderCode !== orderCode || result.status !== 'CANCELLED') {
        throw new ConflictException({
          code: 'PAYMENT_NOT_CANCELLABLE',
          message: 'PayOS did not cancel this payment link.',
        });
      }
    }

    return this.db.transaction(async (manager) => {
      const updated = resultRows<PaymentRow>(
        await manager.query(
          `UPDATE commerce.payments
           SET status = 'CANCELLED', failure_code = 'PAYMENT_CANCELLED',
               updated_at = NOW()
           WHERE id = $1 AND LOWER(provider) = 'payos' AND status = 'PENDING'
           RETURNING id, order_id, provider, provider_payment_id,
             attempt_number, status, currency_code, amount, payment_method,
             failure_code, provider_metadata`,
          [payment.id],
        ),
      );
      if (updated[0]) {
        await this.releaseCheckoutReservation(manager, payment.order_id);
        return {
          paymentId: updated[0].id,
          orderId: updated[0].order_id,
          orderCode,
          status: updated[0].status,
          duplicate: false,
        };
      }

      const current = (await manager.query(
        `SELECT status FROM commerce.payments WHERE id = $1 FOR UPDATE`,
        [payment.id],
      )) as Array<{ status: PaymentRow['status'] }>;
      if (current[0]?.status === 'CANCELLED') {
        return {
          paymentId: payment.id,
          orderId: payment.order_id,
          orderCode,
          status: 'CANCELLED',
          duplicate: true,
        };
      }
      throw new ConflictException({
        code: 'PAYMENT_NOT_CANCELLABLE',
        message: 'The payment status changed and can no longer be cancelled.',
      });
    });
  }

  async completeMockPayment(
    userId: string,
    paymentId: string,
    dto: CompleteMockPaymentDto,
  ) {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.ALLOW_MOCK_PAYMENT_COMPLETE !== 'true'
    ) {
      throw new ForbiddenException({
        code: 'MOCK_PAYMENT_DISABLED',
        message: 'Mock payment completion is disabled in production.',
      });
    }

    return this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT p.id, p.order_id, p.provider, p.provider_payment_id,
                p.attempt_number, p.status, p.currency_code, p.amount,
                p.payment_method, p.failure_code, p.paid_at,
                o.buyer_user_id, o.status AS order_status,
                o.payment_status AS order_payment_status,
                o.checkout_session_id, o.address_snapshot,
                o.shipping_amount
         FROM commerce.payments p
         INNER JOIN commerce.orders o ON o.id = p.order_id
         WHERE p.id = $1
         FOR UPDATE OF p, o`,
        [paymentId],
      )) as Array<
        Omit<PaymentRow, 'provider_metadata'> & {
          paid_at: Date | string | null;
          buyer_user_id: string;
          order_status: string;
          order_payment_status: string;
          checkout_session_id: string | null;
          address_snapshot: Record<string, unknown>;
          shipping_amount: string;
        }
      >;
      const row = rows[0];
      if (!row || row.buyer_user_id !== userId) {
        throw new NotFoundException({
          code: 'PAYMENT_NOT_FOUND',
          message: 'Payment was not found for this user.',
        });
      }
      if (this.provider.name !== 'mock' || row.provider !== 'mock') {
        throw new ConflictException({
          code: 'MOCK_PAYMENT_NOT_SUPPORTED',
          message:
            'Mock completion is only available when PAYMENT_PROVIDER=mock for mock provider payments.',
        });
      }

      if (row.status === dto.status) {
        return {
          paymentId: row.id,
          orderId: row.order_id,
          provider: row.provider,
          providerReference: row.provider_payment_id,
          paymentMethod: row.payment_method,
          attemptNumber: Number(row.attempt_number),
          status: row.status,
          orderStatus: row.order_status,
          paymentStatus: row.order_payment_status,
          amount: row.amount,
          currencyCode: row.currency_code.trim(),
          failureCode: row.failure_code,
          paidAt: row.paid_at,
          applied: false,
          duplicate: true,
        };
      }

      if (dto.status === 'SUCCEEDED') {
        if (
          !['PENDING', 'AUTHORIZED', 'FAILED'].includes(row.status) ||
          row.order_status !== 'PENDING_PAYMENT' ||
          row.order_payment_status === 'PAID'
        ) {
          throw new ConflictException({
            code: 'PAYMENT_STATE_CONFLICT',
            message: 'This payment or order cannot transition to SUCCEEDED.',
          });
        }

        const updatedPayments = resultRows<{ paid_at: Date | string | null }>(
          await manager.query(
            `UPDATE commerce.payments
             SET status = 'SUCCEEDED', failure_code = NULL,
                 failure_message = NULL, paid_at = COALESCE(paid_at, NOW()),
                 updated_at = NOW()
             WHERE id = $1
             RETURNING paid_at`,
            [row.id],
          ),
        );
        await manager.query(
          `UPDATE commerce.orders
           SET status = 'PAID', payment_status = 'PAID', updated_at = NOW()
           WHERE id = $1`,
          [row.order_id],
        );
        await manager.query(
          `UPDATE commerce.payments
           SET status = 'CANCELLED', updated_at = NOW()
           WHERE order_id = $1 AND id <> $2
             AND status IN ('PENDING', 'AUTHORIZED')`,
          [row.order_id, row.id],
        );

        if (row.checkout_session_id) {
          await manager.query(
            `UPDATE commerce.promotion_redemptions
             SET status = 'COMMITTED', order_id = $2,
                 committed_at = NOW(), redeemed_at = NOW()
             WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
            [row.checkout_session_id, row.order_id],
          );
          const sessionRows = resultRows<{
            inventory_reservation_id: string | null;
          }>(
            await manager.query(
              `UPDATE commerce.checkout_sessions
               SET status = 'ORDER_CREATED', updated_at = NOW()
               WHERE id = $1 AND status = 'OPEN'
               RETURNING inventory_reservation_id`,
              [row.checkout_session_id],
            ),
          );
          const reservationId = sessionRows[0]?.inventory_reservation_id;
          if (reservationId) {
            await manager.query(
              `INSERT INTO commerce.outbox_events (
                 id, event_type, aggregate_type, aggregate_id, payload
               )
               VALUES ($1, 'InventoryCommitRequested',
                       'ORDER', $2, $3::jsonb)`,
              [
                randomUUID(),
                row.order_id,
                JSON.stringify({
                  orderId: row.order_id,
                  checkoutSessionId: row.checkout_session_id,
                  reservationId,
                }),
              ],
            );
          }
        }

        await manager.query(
          `INSERT INTO commerce.order_status_history (
             id, order_id, previous_status, new_status, reason_code, metadata
           )
           VALUES ($1, $2, $3, 'PAID', 'PAYMENT_SUCCEEDED', $4::jsonb)`,
          [
            randomUUID(),
            row.order_id,
            row.order_status,
            JSON.stringify({
              paymentId: row.id,
              provider: row.provider,
              mode: 'mock_complete',
            }),
          ],
        );
        const paidItems = await manager.query(
          `SELECT sku_id AS "skuId", product_id AS "productId",
                  seller_id AS "sellerId", quantity,
                  line_total_amount AS "lineTotalAmount"
           FROM commerce.order_items
           WHERE order_id = $1`,
          [row.order_id],
        );
        await manager.query(
          `INSERT INTO commerce.event_outbox (
             id, event_type, event_version, aggregate_id, payload
           )
           VALUES ($1, 'OrderPaid', 1, $2, $3::jsonb)`,
          [
            randomUUID(),
            row.order_id,
            JSON.stringify({
              orderId: row.order_id,
              buyerId: row.buyer_user_id,
              items: paidItems,
              shippingAddress: row.address_snapshot ?? {},
              shippingFee: String(row.shipping_amount ?? 0),
              amount: String(row.amount),
              currency: row.currency_code.trim(),
              paymentMethod: row.payment_method ?? row.provider,
              transactionRef: row.provider_payment_id,
              paidAt: updatedPayments[0]?.paid_at
                ? new Date(updatedPayments[0].paid_at).toISOString()
                : new Date().toISOString(),
            }),
          ],
        );
        await manager.query(
          `INSERT INTO commerce.outbox_events (
             id, event_type, aggregate_type, aggregate_id, payload
           )
           VALUES ($1, 'commerce.payment.succeeded', 'ORDER', $2, $3::jsonb)`,
          [
            randomUUID(),
            row.order_id,
            JSON.stringify({
              paymentId: row.id,
              orderId: row.order_id,
              buyerUserId: row.buyer_user_id,
              checkoutSessionId: row.checkout_session_id,
              provider: row.provider,
              status: 'SUCCEEDED',
              amount: row.amount,
              currencyCode: row.currency_code.trim(),
              items: paidItems,
            }),
          ],
        );

        return {
          paymentId: row.id,
          orderId: row.order_id,
          provider: row.provider,
          providerReference: row.provider_payment_id,
          paymentMethod: row.payment_method,
          attemptNumber: Number(row.attempt_number),
          status: 'SUCCEEDED',
          orderStatus: 'PAID',
          paymentStatus: 'PAID',
          amount: row.amount,
          currencyCode: row.currency_code.trim(),
          failureCode: null,
          paidAt: updatedPayments[0]?.paid_at ?? new Date().toISOString(),
          applied: true,
          duplicate: false,
        };
      }

      if (
        row.status !== 'PENDING' ||
        row.order_status !== 'PENDING_PAYMENT' ||
        row.order_payment_status === 'PAID'
      ) {
        throw new ConflictException({
          code: 'PAYMENT_STATE_CONFLICT',
          message:
            'Only a pending payment on an unpaid order can transition to FAILED.',
        });
      }

      const failureCode = dto.failureCode ?? 'MOCK_PAYMENT_FAILED';
      await manager.query(
        `UPDATE commerce.payments
         SET status = 'FAILED', failure_code = $2, updated_at = NOW()
         WHERE id = $1`,
        [row.id, failureCode],
      );
      await manager.query(
        `UPDATE commerce.orders
         SET payment_status = 'FAILED', updated_at = NOW()
         WHERE id = $1 AND payment_status <> 'PAID'`,
        [row.order_id],
      );
      await manager.query(
        `INSERT INTO commerce.outbox_events (
           id, event_type, aggregate_type, aggregate_id, payload
         )
         VALUES ($1, 'commerce.payment.failed', 'ORDER', $2, $3::jsonb)`,
        [
          randomUUID(),
          row.order_id,
          JSON.stringify({
            paymentId: row.id,
            orderId: row.order_id,
            buyerUserId: row.buyer_user_id,
            checkoutSessionId: row.checkout_session_id,
            provider: row.provider,
            status: 'FAILED',
            failureCode,
            amount: row.amount,
            currencyCode: row.currency_code.trim(),
          }),
        ],
      );

      return {
        paymentId: row.id,
        orderId: row.order_id,
        provider: row.provider,
        providerReference: row.provider_payment_id,
        paymentMethod: row.payment_method,
        attemptNumber: Number(row.attempt_number),
        status: 'FAILED',
        orderStatus: row.order_status,
        paymentStatus: 'FAILED',
        amount: row.amount,
        currencyCode: row.currency_code.trim(),
        failureCode,
        paidAt: null,
        applied: true,
        duplicate: false,
      };
    });
  }

  private async resolveReconciliation(
    manager: EntityManager,
    payment: PaymentRow,
  ): Promise<void> {
    const rows = resultRows<{ id: string; order_id: string }>(
      await manager.query(
        `UPDATE commerce.payment_reconciliations
         SET status = 'RESOLVED', resolved_at = NOW()
         WHERE provider = $1 AND source_type = 'PAYMENT_INTENT'
           AND source_key = $2 AND status = 'OPEN'
         RETURNING id, order_id`,
        [payment.provider, payment.id],
      ),
    );
    for (const row of rows) {
      await manager.query(
        `INSERT INTO commerce.outbox_events (
           id, event_type, aggregate_type, aggregate_id, payload
         )
         VALUES ($1, 'commerce.payment.reconciliation_resolved',
                 'ORDER', $2, $3::jsonb)`,
        [
          randomUUID(),
          row.order_id,
          JSON.stringify({ orderId: row.order_id, paymentId: payment.id }),
        ],
      );
    }
  }

  private async prepareIntent(
    manager: EntityManager,
    userId: string,
    orderId: string,
    scope: string,
    idempotencyKey: string,
    paymentMethod: string,
  ): Promise<IntentContext> {
    const orderRows = (await manager.query(
      `SELECT id, buyer_user_id, status, payment_status, currency_code,
              total_amount, payment_deadline <= NOW() AS is_payment_expired
       FROM commerce.orders
       WHERE id = $1
       FOR UPDATE`,
      [orderId],
    )) as OrderRow[];
    const order = orderRows[0];
    if (!order || order.buyer_user_id !== userId) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order was not found for this user.',
      });
    }
    if (paymentMethod !== 'PAYOS') {
      throw new BadRequestException({
        code: 'PAYMENT_METHOD_NOT_SUPPORTED',
        message: 'Only PayOS online payment is supported.',
      });
    }

    const existingRows = (await manager.query(
      `SELECT id, order_id, provider, provider_payment_id, attempt_number,
              status, currency_code, amount, payment_method, failure_code,
              provider_metadata
       FROM commerce.payments
       WHERE idempotency_scope = $1 AND idempotency_key = $2
       FOR UPDATE`,
      [scope, idempotencyKey],
    )) as PaymentRow[];
    const existing = existingRows[0];
    if (existing) {
      if (
        existing.order_id !== orderId ||
        existing.payment_method !== paymentMethod ||
        existing.amount !== order.total_amount ||
        existing.currency_code.trim() !== order.currency_code.trim()
      ) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message:
            'This Idempotency-Key was already used with different payment details.',
        });
      }
      const metadata = this.paymentMetadata(existing);
      const isPayos = this.isPayosProvider(existing.provider);
      const hasCheckoutUrl = !isPayos || Boolean(metadata.paymentUrl?.trim());
      const shouldRetryProvider =
        existing.status === 'PENDING' &&
        (!hasCheckoutUrl ||
          existing.failure_code === 'PAYMENT_PROVIDER_TIMEOUT' ||
          existing.failure_code === 'PAYMENT_PROVIDER_UNAVAILABLE');
      return {
        payment: existing,
        order,
        shouldCallProvider: shouldRetryProvider,
      };
    }

    if (order.is_payment_expired) {
      throw new ConflictException({
        code: 'ORDER_PAYMENT_EXPIRED',
        message: 'The payment deadline for this order has expired.',
      });
    }
    if (
      order.status !== 'PENDING_PAYMENT' ||
      !['UNPAID', 'PENDING', 'FAILED'].includes(order.payment_status)
    ) {
      throw new ConflictException({
        code: 'ORDER_NOT_PAYABLE',
        message: 'Only an active, unpaid order can receive a payment intent.',
      });
    }
    if (!/^[1-9]\d*$/.test(order.total_amount)) {
      throw new BadRequestException({
        code: 'ORDER_AMOUNT_INVALID',
        message: 'The order does not have a valid payable amount.',
      });
    }
    const activeAttempts = (await manager.query(
      `SELECT id, order_id, provider, provider_payment_id, attempt_number,
              status, currency_code, amount, payment_method, failure_code,
              provider_metadata
       FROM commerce.payments
       WHERE order_id = $1 AND status IN ('PENDING', 'AUTHORIZED')
       ORDER BY attempt_number DESC, created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [orderId],
    )) as PaymentRow[];
    if (activeAttempts.length > 0) {
      const activeAttempt = activeAttempts[0];
      const metadata = this.paymentMetadata(activeAttempt);
      const isPayos = this.isPayosProvider(activeAttempt.provider);
      const hasCheckoutUrl = !isPayos || Boolean(metadata.paymentUrl?.trim());
      return {
        payment: activeAttempt,
        order,
        shouldCallProvider:
          activeAttempt.status === 'PENDING' && !hasCheckoutUrl,
      };
    }
    const attemptRows = (await manager.query(
      `SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_attempt
       FROM commerce.payments
       WHERE order_id = $1`,
      [orderId],
    )) as Array<{ next_attempt: number | string }>;
    const paymentId = randomUUID();
    const insertRows = (await manager.query(
      `INSERT INTO commerce.payments (
         id, order_id, provider, attempt_number, status, currency_code,
         amount, payment_method, idempotency_scope, idempotency_key,
         provider_metadata
       )
       VALUES ($1, $2, $3, $4, 'PENDING', $5, $6, $7, $8, $9, '{}'::jsonb)
       RETURNING id, order_id, provider, provider_payment_id,
         attempt_number, status, currency_code, amount, payment_method,
         failure_code, provider_metadata`,
      [
        paymentId,
        orderId,
        this.provider.name,
        Number(attemptRows[0].next_attempt),
        order.currency_code.trim(),
        order.total_amount,
        paymentMethod,
        scope,
        idempotencyKey,
      ],
    )) as PaymentRow[];
    if (!insertRows[0]) {
      throw new InternalServerErrorException({
        code: 'PAYMENT_INTENT_CREATE_FAILED',
        message: 'The payment intent could not be created.',
      });
    }
    return { payment: insertRows[0], order, shouldCallProvider: true };
  }

  private async releaseCheckoutReservation(
    manager: EntityManager,
    orderId: string,
  ): Promise<void> {
    const orderRows = resultRows<{ checkout_session_id: string | null }>(
      await manager.query(
        `SELECT checkout_session_id
         FROM commerce.orders
         WHERE id = $1
         FOR UPDATE`,
        [orderId],
      ),
    );
    const checkoutSessionId = orderRows[0]?.checkout_session_id;
    if (!checkoutSessionId) return;

    const sessionRows = resultRows<{
      inventory_reservation_id: string | null;
    }>(
      await manager.query(
        `SELECT inventory_reservation_id
         FROM commerce.checkout_sessions
         WHERE id = $1
         FOR UPDATE`,
        [checkoutSessionId],
      ),
    );
    const reservationId = sessionRows[0]?.inventory_reservation_id;
    if (!sessionRows[0]) return;

    await manager.query(
      `UPDATE commerce.promotion_redemptions
       SET status = 'RELEASED', released_at = NOW()
       WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
      [checkoutSessionId],
    );
    await manager.query(
      `UPDATE commerce.checkout_sessions
       SET status = 'CANCELLED', updated_at = NOW()
       WHERE id = $1 AND status IN ('OPEN', 'ORDER_CREATED')`,
      [checkoutSessionId],
    );
    if (!reservationId) return;

    const reservationRows = resultRows<{
      inventory_reservation_status: 'PENDING' | 'RESERVED' | 'RELEASED';
    }>(
      await manager.query(
        `UPDATE commerce.checkout_sessions
         SET inventory_reservation_status = 'RELEASED', updated_at = NOW()
         WHERE id = $1 AND inventory_reservation_status = 'RESERVED'
         RETURNING inventory_reservation_status`,
        [checkoutSessionId],
      ),
    );
    if (reservationRows.length === 0) return;

    await manager.query(
      `INSERT INTO commerce.outbox_events (
         id, event_type, aggregate_type, aggregate_id, payload
       )
       VALUES ($1, 'InventoryReleaseRequested',
               'ORDER', $2, $3::jsonb)`,
      [
        randomUUID(),
        orderId,
        JSON.stringify({
          orderId,
          checkoutSessionId,
          reservationId,
        }),
      ],
    );
  }

  private normalizeMetadata(
    metadata: MaskedPaymentMetadata | undefined,
  ): Record<string, string> {
    const safe: Record<string, string> = {};
    if (!metadata) return safe;
    if (
      metadata.brand !== undefined &&
      /^[A-Za-z0-9 _-]{1,32}$/.test(metadata.brand)
    ) {
      safe.brand = metadata.brand;
    } else if (metadata.brand !== undefined) {
      throw new InternalServerErrorException({
        code: 'PAYMENT_PROVIDER_METADATA_INVALID',
        message: 'The payment provider returned invalid masked metadata.',
      });
    }
    if (
      metadata.maskedAccount !== undefined &&
      /^(?:\*{4,12}|\*{2,8}\d{4})$/.test(metadata.maskedAccount)
    ) {
      safe.maskedAccount = metadata.maskedAccount;
    } else if (metadata.maskedAccount !== undefined) {
      throw new InternalServerErrorException({
        code: 'PAYMENT_PROVIDER_METADATA_INVALID',
        message: 'The payment provider returned invalid masked metadata.',
      });
    }
    if (metadata.paymentUrl !== undefined) {
      safe.paymentUrl = metadata.paymentUrl;
    }
    if (metadata.qrCode !== undefined) {
      if (
        metadata.qrCode.length > 4096 ||
        /[\u0000-\u001f\u007f]/.test(metadata.qrCode)
      ) {
        throw new InternalServerErrorException({
          code: 'PAYMENT_PROVIDER_METADATA_INVALID',
          message: 'The payment provider returned invalid QR data.',
        });
      }
      safe.qrCode = metadata.qrCode;
    }
    return safe;
  }

  private toPayosOrderCode(value: string): number {
    if (!/^[1-9]\d{0,15}$/.test(value)) {
      throw new BadRequestException({
        code: 'PAYMENT_ORDER_CODE_INVALID',
        message: 'PayOS orderCode must be a positive safe integer.',
      });
    }
    const orderCode = Number(value);
    if (!Number.isSafeInteger(orderCode)) {
      throw new BadRequestException({
        code: 'PAYMENT_ORDER_CODE_INVALID',
        message: 'PayOS orderCode must be a positive safe integer.',
      });
    }
    return orderCode;
  }

  private isPayosProvider(provider: string): boolean {
    return provider.trim().toLowerCase() === 'payos';
  }

  private paymentMetadata(payment: PaymentRow): Record<string, string> {
    if (typeof payment.provider_metadata === 'string') {
      try {
        return JSON.parse(payment.provider_metadata) as Record<string, string>;
      } catch {
        return {};
      }
    }
    return payment.provider_metadata ?? {};
  }

  private normalizeFailureCode(code: string | undefined): string {
    if (code && /^[A-Z0-9_]{1,128}$/.test(code)) return code;
    throw new InternalServerErrorException({
      code: 'PAYMENT_PROVIDER_RESPONSE_INVALID',
      message: 'The payment provider returned an invalid failure code.',
    });
  }

  private toResponse(row: PaymentRow) {
    const metadata = this.paymentMetadata(row);
    return {
      paymentId: row.id,
      orderId: row.order_id,
      provider: row.provider,
      providerReference: row.provider_payment_id,
      attemptNumber: row.attempt_number,
      status: row.status,
      amount: row.amount,
      currencyCode: row.currency_code.trim(),
      paymentMethod: row.payment_method,
      failureCode: row.failure_code,
      maskedMetadata: metadata,
      retryable:
        row.status === 'PENDING' &&
        (row.failure_code === 'PAYMENT_PROVIDER_TIMEOUT' ||
          row.failure_code === 'PAYMENT_PROVIDER_UNAVAILABLE'),
    };
  }
}
