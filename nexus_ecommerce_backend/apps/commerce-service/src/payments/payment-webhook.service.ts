import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { PAYMENT_PROVIDER } from './payment-provider.js';
import type {
  PaymentProvider,
  PaymentWebhookEvent,
} from './payment-provider.js';
import { resultRows } from './query-result.js';

interface PaymentWebhookRow extends PaymentWebhookEvent {
  paymentReference: string;
  provider: string;
  paymentId: string;
  paymentStatus:
    | 'PENDING'
    | 'AUTHORIZED'
    | 'SUCCEEDED'
    | 'FAILED'
    | 'CANCELLED'
    | 'PARTIALLY_REFUNDED'
    | 'REFUNDED';
  orderStatus: string;
  orderPaymentStatus: string;
  orderAmount: string;
  orderCurrency: string;
  checkoutSessionId: string | null;
}

interface LockedOrderRow {
  id: string;
  status: string;
  paymentStatus: string;
  totalAmount: string;
  currencyCode: string;
  checkoutSessionId: string | null;
  addressSnapshot?: Record<string, unknown>;
  shippingFee?: string;
}

interface RefundWebhookRow {
  id: string;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  amount: string;
  currencyCode: string;
  reasonCode: string;
  paymentId: string;
}

interface WalletTopUpWebhookRow {
  id: string;
  user_id: string;
  amount: string;
  currency_code: string;
  status: 'CREATING' | 'PENDING' | 'PAID' | 'FAILED';
}

@Injectable()
export class PaymentWebhookService {
  private readonly logger = new Logger(PaymentWebhookService.name);

  constructor(
    private readonly db: DataSource,
    @Inject(PAYMENT_PROVIDER)
    private readonly provider: PaymentProvider,
  ) {}

  /** Applies a PayOS PAID lookup using same locked transaction path as webhook. */
  async reconcilePayosPayment(
    orderId: string,
    paymentId: string,
    orderCode: number,
    amount: string,
    currencyCode: string,
  ) {
    return this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT p.id AS "paymentId", p.order_id AS "orderId",
                p.provider, p.provider_payment_id AS "paymentReference",
                p.amount, p.currency_code AS "currencyCode",
                p.status AS "paymentStatus",
                o.status AS "orderStatus",
                o.payment_status AS "orderPaymentStatus",
                o.total_amount AS "orderAmount",
                o.currency_code AS "orderCurrency",
                o.checkout_session_id AS "checkoutSessionId",
                o.address_snapshot AS "addressSnapshot",
                o.shipping_amount AS "shippingFee"
         FROM commerce.payments p
         JOIN commerce.orders o ON o.id = p.order_id
         WHERE p.id = $1 AND p.order_id = $2
         FOR UPDATE OF p, o`,
        [paymentId, orderId],
      )) as Array<PaymentWebhookRow>;
      const payment = rows[0];
      if (!payment) return { applied: false, duplicate: false };
      if (
        payment.provider.toLowerCase() !== 'payos' ||
        payment.paymentReference !== String(orderCode) ||
        payment.amount !== amount ||
        payment.currencyCode.trim() !== currencyCode.trim() ||
        payment.orderAmount !== amount ||
        payment.orderCurrency.trim() !== currencyCode.trim()
      ) {
        return { applied: false, duplicate: false };
      }
      if (
        payment.paymentStatus === 'SUCCEEDED' &&
        payment.orderPaymentStatus === 'PAID'
      ) {
        return { applied: false, duplicate: true };
      }
      if (
        !['PENDING', 'AUTHORIZED'].includes(payment.paymentStatus) ||
        payment.orderStatus !== 'PENDING_PAYMENT' ||
        payment.orderPaymentStatus === 'PAID'
      ) {
        return { applied: false, duplicate: false };
      }

      await manager.query(
        `UPDATE commerce.payments
         SET status = 'SUCCEEDED', failure_code = NULL,
             failure_message = NULL, paid_at = COALESCE(paid_at, NOW()),
             updated_at = NOW()
         WHERE id = $1`,
        [payment.paymentId],
      );
      await manager.query(
        `UPDATE commerce.orders
         SET status = 'PAID', payment_status = 'PAID', updated_at = NOW()
         WHERE id = $1 AND payment_status <> 'PAID'`,
        [payment.orderId],
      );
      await this.commitCheckout(manager, payment);
      await this.insertStatusHistory(manager, payment);
      await this.insertOutboxEvent(
        manager,
        {
          eventId: `payos-poll:${payment.paymentId}`,
          eventType: 'payment.succeeded',
          kind: 'PAYMENT',
          paymentReference: payment.paymentReference,
          orderId: payment.orderId,
          amount,
          currencyCode,
          status: 'SUCCEEDED',
        },
        payment,
      );
      return { applied: true, duplicate: false };
    });
  }

  async verifySignature(
    providerName: string,
    rawBody: Buffer,
    signature: string | undefined,
    timestamp: string | undefined,
    secret: string,
    requestId?: string,
  ): Promise<boolean> {
    const normalizedProvider = providerName.trim().toLowerCase();
    if (normalizedProvider !== this.provider.name.toLowerCase()) {
      this.logger.warn(
        `Webhook signature rejected provider=${this.safeLogValue(normalizedProvider)} requestId=${this.maskIdentifier(requestId)}`,
      );
      return false;
    }
    const verified = await this.provider.verifyWebhookSignature(
      rawBody,
      signature,
      timestamp,
      secret,
    );
    const message =
      `Webhook signature ${verified ? 'accepted' : 'rejected'} ` +
      `provider=${this.safeLogValue(normalizedProvider)} ` +
      `requestId=${this.maskIdentifier(requestId)}`;
    if (verified) this.logger.log(message);
    else this.logger.warn(message);
    return verified;
  }

  async handleVnpayCallback(
    query: Record<string, unknown>,
    mode: 'RETURN' | 'IPN',
  ) {
    if (this.provider.name !== 'vnpay') {
      throw new NotFoundException({
        code: 'PAYMENT_PROVIDER_NOT_FOUND',
        message: 'VNPay payment provider is not active.',
      });
    }

    const vnpParams: Record<string, string> = {};
    for (const [key, rawValue] of Object.entries(query)) {
      if (!key.startsWith('vnp_')) continue;
      const value = Array.isArray(rawValue) ? rawValue[0] : rawValue;
      if (typeof value === 'string' && value.length > 0) {
        vnpParams[key] = value;
      }
    }

    const rawSignatureCheckBody = Buffer.from(
      JSON.stringify(vnpParams),
      'utf8',
    );
    const isValidSignature = this.provider.verifyWebhookSignature(
      rawSignatureCheckBody,
      vnpParams.vnp_SecureHash,
      undefined,
      '',
    );
    if (!isValidSignature) {
      if (mode === 'IPN') {
        return { RspCode: '97', Message: 'Invalid Checksum' };
      }
      throw new UnauthorizedException({
        code: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
        message: 'The VNPay callback signature is invalid.',
      });
    }

    const txnRef = vnpParams.vnp_TxnRef;
    if (!txnRef) {
      if (mode === 'IPN') {
        return { RspCode: '01', Message: 'Order not found' };
      }
      throw new BadRequestException({
        code: 'VNPAY_TXN_REF_MISSING',
        message: 'Missing vnp_TxnRef in VNPay callback.',
      });
    }

    const paymentRows = (await this.db.query(
      `SELECT id AS "paymentId", order_id AS "orderId"
       FROM commerce.payments
       WHERE provider = $1 AND provider_payment_id = $2
       LIMIT 1`,
      [this.provider.name, txnRef],
    )) as Array<{ paymentId: string; orderId: string }>;
    const paymentRecord = paymentRows[0];
    if (!paymentRecord) {
      if (mode === 'IPN') {
        return { RspCode: '01', Message: 'Order not found' };
      }
      throw new NotFoundException({
        code: 'PAYMENT_ORDER_NOT_FOUND',
        message: 'No order matches this VNPay transaction reference.',
      });
    }

    const payloadBody = Buffer.from(
      JSON.stringify({ ...vnpParams, orderId: paymentRecord.orderId }),
      'utf8',
    );
    const processed = await this.process('vnpay', payloadBody);

    if (mode === 'IPN') {
      if (
        'reconciliationRequired' in processed &&
        processed.reconciliationRequired
      ) {
        return processed.reasonCode ===
          'PAYMENT_WEBHOOK_AMOUNT_CURRENCY_MISMATCH'
          ? { RspCode: '04', Message: 'Invalid amount' }
          : { RspCode: '99', Message: 'Unknown error' };
      }
      if (processed.duplicate) {
        return { RspCode: '02', Message: 'Order already confirmed' };
      }
      return { RspCode: '00', Message: 'Confirm Success' };
    }

    const isSuccess =
      vnpParams.vnp_ResponseCode === '00' &&
      (!vnpParams.vnp_TransactionStatus ||
        vnpParams.vnp_TransactionStatus === '00') &&
      !(
        'reconciliationRequired' in processed &&
        processed.reconciliationRequired
      );
    const amountVnd =
      vnpParams.vnp_Amount && /^\d+$/.test(vnpParams.vnp_Amount)
        ? (BigInt(vnpParams.vnp_Amount) / 100n).toString()
        : '0';

    return {
      success: isSuccess,
      code: vnpParams.vnp_ResponseCode ?? '99',
      message: isSuccess
        ? 'Thanh toán VNPay thành công.'
        : 'Thanh toán VNPay không thành công hoặc đã bị hủy.',
      orderId: paymentRecord.orderId,
      paymentId: paymentRecord.paymentId,
      txnRef,
      transactionNo: vnpParams.vnp_TransactionNo ?? null,
      bankCode: vnpParams.vnp_BankCode ?? null,
      amount: amountVnd,
      currencyCode: 'VND',
      orderStatus: isSuccess ? 'PAID' : 'PENDING_PAYMENT',
      paymentStatus: isSuccess ? 'SUCCEEDED' : 'FAILED',
      applied: 'applied' in processed ? processed.applied : false,
      duplicate: processed.duplicate,
    };
  }

  async process(providerName: string, rawBody: Buffer) {
    const normalizedProvider = providerName.trim().toLowerCase();
    if (normalizedProvider !== this.provider.name.toLowerCase()) {
      throw new NotFoundException({
        code: 'PAYMENT_PROVIDER_NOT_FOUND',
        message: 'The payment provider is not configured.',
      });
    }
    let event: PaymentWebhookEvent;
    try {
      event = this.provider.parseWebhook(rawBody);
    } catch (error) {
      this.logger.warn(
        `Webhook parse failed provider=${normalizedProvider} error=${this.safeErrorCode(error)}`,
      );
      throw error;
    }
    this.logger.log(
      `Webhook received provider=${normalizedProvider} eventId=${this.maskIdentifier(event.eventId)} eventType=${event.eventType} status=${event.status} paymentReference=${this.maskIdentifier(event.paymentReference)} orderId=${this.maskIdentifier(event.orderId)} amount=${event.amount} currency=${event.currencyCode}`,
    );
    const result = await this.db.transaction(async (manager) => {
      if (normalizedProvider === 'payos') {
        const payments = (await manager.query(
          `SELECT order_id
           FROM commerce.payments
           WHERE LOWER(provider) = $1 AND provider_payment_id = $2
           FOR UPDATE`,
          [normalizedProvider, event.paymentReference],
        )) as Array<{ order_id: string }>;
        if (payments[0]) {
          event = { ...event, orderId: payments[0].order_id };
        }
      }

      const inserted = await manager.query(
        `INSERT INTO commerce.provider_events (
           id, provider, provider_event_id, event_type, payload,
           processing_status
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, 'PROCESSING')
         ON CONFLICT (provider, provider_event_id) DO NOTHING
         RETURNING id`,
        [
          randomUUID(),
          normalizedProvider,
          event.eventId,
          event.eventType,
          JSON.stringify(event),
        ],
      );
      if (inserted.length === 0) {
        return { received: true, duplicate: true };
      }

      const topUpRows = (await manager.query(
        `SELECT id, user_id, amount, currency_code, status
         FROM commerce.wallet_top_up_intents
         WHERE LOWER(provider) = $1 AND provider_payment_id = $2
         FOR UPDATE`,
        [normalizedProvider, event.paymentReference],
      )) as WalletTopUpWebhookRow[];
      if (topUpRows[0]) {
        return this.applyWalletTopUpEvent(
          manager,
          normalizedProvider,
          event,
          topUpRows[0],
        );
      }

      const orderRows = event.orderId
        ? ((await manager.query(
            `SELECT id, status, payment_status AS "paymentStatus",
                    total_amount AS "totalAmount",
                    currency_code AS "currencyCode",
                    checkout_session_id AS "checkoutSessionId",
                    address_snapshot AS "addressSnapshot",
                    shipping_amount AS "shippingFee"
             FROM commerce.orders
             WHERE id = $1
             FOR UPDATE`,
            [event.orderId],
          )) as LockedOrderRow[])
        : [];
      const order = orderRows[0];
      const rows = order
        ? ((await manager.query(
            `SELECT id AS "paymentId", provider,
                    provider_payment_id AS "paymentReference",
                    order_id AS "orderId", amount,
                    currency_code AS "currencyCode", status AS "paymentStatus"
             FROM commerce.payments
             WHERE LOWER(provider) = $1
               AND provider_payment_id = $2
               AND order_id = $3
             FOR UPDATE`,
            [normalizedProvider, event.paymentReference, event.orderId],
          )) as Array<{
            paymentId: string;
            provider: string;
            paymentReference: string;
            orderId: string;
            amount: string;
            currencyCode: string;
            paymentStatus: PaymentWebhookRow['paymentStatus'];
          }>)
        : [];
      const storedPayment = rows[0];
      if (!order || !storedPayment) {
        return this.recordReconciliation(manager, {
          provider: normalizedProvider,
          event,
          reasonCode: 'PAYMENT_WEBHOOK_REFERENCE_MISMATCH',
          orderId: order?.id ?? (event.orderId || undefined),
          paymentId: storedPayment?.paymentId,
          details: {
            eventPaymentReference: event.paymentReference,
            referenceMatched: Boolean(storedPayment),
          },
        });
      }
      const payment: PaymentWebhookRow = {
        ...event,
        ...storedPayment,
        orderStatus: order.status,
        orderPaymentStatus: order.paymentStatus,
        orderAmount: order.totalAmount,
        orderCurrency: order.currencyCode,
        checkoutSessionId: order.checkoutSessionId,
        addressSnapshot: order.addressSnapshot ?? {},
        shippingFee: order.shippingFee ?? '0',
      };

      if (event.kind === 'REFUND') {
        const refundRows = (await manager.query(
          `SELECT id, status, amount, currency_code AS "currencyCode",
                  reason_code AS "reasonCode", payment_id AS "paymentId"
           FROM commerce.refunds
           WHERE payment_id = $1 AND order_id = $2
             AND provider_refund_id = $3
           FOR UPDATE`,
          [payment.paymentId, event.orderId, event.refundReference],
        )) as RefundWebhookRow[];
        const refund = refundRows[0];
        if (!refund) {
          return this.recordReconciliation(manager, {
            provider: normalizedProvider,
            event,
            reasonCode: 'REFUND_WEBHOOK_REFERENCE_MISMATCH',
            orderId: event.orderId,
            paymentId: payment.paymentId,
            details: { refundReferenceMatched: false },
          });
        }
        if (
          refund.amount !== event.amount ||
          refund.currencyCode.trim() !== event.currencyCode ||
          order.currencyCode.trim() !== event.currencyCode
        ) {
          return this.recordReconciliation(manager, {
            provider: normalizedProvider,
            event,
            reasonCode: 'REFUND_WEBHOOK_AMOUNT_CURRENCY_MISMATCH',
            orderId: event.orderId,
            paymentId: payment.paymentId,
            refundId: refund.id,
            details: {
              expectedAmount: refund.amount,
              receivedAmount: event.amount,
              expectedCurrency: refund.currencyCode.trim(),
              receivedCurrency: event.currencyCode,
            },
          });
        }
        if (
          (refund.status === 'SUCCEEDED' && event.status === 'FAILED') ||
          (refund.status === 'FAILED' && event.status === 'SUCCEEDED')
        ) {
          return this.recordReconciliation(manager, {
            provider: normalizedProvider,
            event,
            reasonCode: 'REFUND_TERMINAL_STATUS_CONFLICT',
            orderId: event.orderId,
            paymentId: payment.paymentId,
            refundId: refund.id,
            details: {
              storedRefundStatus: refund.status,
              receivedStatus: event.status,
            },
          });
        }
        const applied = await this.applyRefundEvent(
          manager,
          event,
          payment,
          order,
          refund,
        );
        await this.markEventProcessed(
          manager,
          normalizedProvider,
          event.eventId,
        );
        return {
          received: true,
          duplicate: false,
          applied,
          refundId: refund.id,
          status: event.status,
        };
      }

      if (
        storedPayment.amount !== event.amount ||
        order.totalAmount !== event.amount ||
        storedPayment.currencyCode.trim() !== event.currencyCode ||
        order.currencyCode.trim() !== event.currencyCode
      ) {
        return this.recordReconciliation(manager, {
          provider: normalizedProvider,
          event,
          reasonCode: 'PAYMENT_WEBHOOK_AMOUNT_CURRENCY_MISMATCH',
          orderId: event.orderId,
          paymentId: payment.paymentId,
          details: {
            expectedAmount: order.totalAmount,
            receivedAmount: event.amount,
            expectedCurrency: order.currencyCode.trim(),
            receivedCurrency: event.currencyCode,
          },
        });
      }

      let applied = false;
      if (
        event.status === 'SUCCEEDED' &&
        ['PENDING', 'AUTHORIZED'].includes(payment.paymentStatus) &&
        payment.orderStatus === 'PENDING_PAYMENT' &&
        payment.orderPaymentStatus !== 'PAID'
      ) {
        await manager.query(
          `UPDATE commerce.payments
           SET status = 'SUCCEEDED', failure_code = NULL,
               failure_message = NULL, paid_at = COALESCE(paid_at, NOW()),
               updated_at = NOW()
           WHERE id = $1`,
          [payment.paymentId],
        );
        await manager.query(
          `UPDATE commerce.orders
           SET status = 'PAID', payment_status = 'PAID', updated_at = NOW()
           WHERE id = $1`,
          [event.orderId],
        );
        await this.commitCheckout(manager, payment);
        await this.insertStatusHistory(manager, payment);
        await this.insertOutboxEvent(manager, event, payment);
        applied = true;
      } else if (
        event.status === 'FAILED' &&
        payment.paymentStatus === 'PENDING' &&
        payment.orderPaymentStatus !== 'PAID' &&
        payment.orderStatus === 'PENDING_PAYMENT'
      ) {
        await manager.query(
          `UPDATE commerce.payments
           SET status = 'FAILED', failure_code = $2, updated_at = NOW()
           WHERE id = $1`,
          [payment.paymentId, event.failureCode],
        );
        await manager.query(
          `UPDATE commerce.orders
           SET payment_status = 'FAILED', updated_at = NOW()
           WHERE id = $1 AND payment_status <> 'PAID'`,
          [event.orderId],
        );
        await this.cancelCheckout(manager, payment);
        await this.insertOutboxEvent(manager, event, payment);
        applied = true;
      } else if (event.status === 'PENDING') {
        applied = payment.paymentStatus === 'PENDING';
      } else if (
        event.kind === 'PAYMENT' &&
        event.status === 'SUCCEEDED' &&
        payment.paymentStatus === 'FAILED'
      ) {
        return this.recordReconciliation(manager, {
          provider: normalizedProvider,
          event,
          reasonCode: 'PAYMENT_SUCCEEDED_AFTER_FAILURE',
          orderId: event.orderId,
          paymentId: payment.paymentId,
          details: {
            orderStatus: payment.orderStatus,
            paymentStatus: payment.paymentStatus,
          },
        });
      } else if (
        event.kind === 'PAYMENT' &&
        event.status === 'SUCCEEDED' &&
        payment.paymentStatus !== 'SUCCEEDED' &&
        payment.orderPaymentStatus === 'PAID'
      ) {
        return this.recordReconciliation(manager, {
          provider: normalizedProvider,
          event,
          reasonCode: 'PAYMENT_SUCCEEDED_AFTER_ORDER_PAYMENT',
          orderId: event.orderId,
          paymentId: payment.paymentId,
          details: {
            orderStatus: payment.orderStatus,
            paymentStatus: payment.paymentStatus,
          },
        });
      } else if (
        event.kind === 'PAYMENT' &&
        event.status === 'SUCCEEDED' &&
        payment.paymentStatus === 'CANCELLED'
      ) {
        return this.recordReconciliation(manager, {
          provider: normalizedProvider,
          event,
          reasonCode: 'PAYMENT_SUCCEEDED_AFTER_CANCELLATION',
          orderId: event.orderId,
          paymentId: payment.paymentId,
          details: {
            orderStatus: payment.orderStatus,
            paymentStatus: payment.paymentStatus,
          },
        });
      }

      await this.markEventProcessed(manager, normalizedProvider, event.eventId);
      return {
        received: true,
        duplicate: false,
        applied,
        paymentId: payment.paymentId,
        status: event.status,
      };
    });
    const outcome = result as {
      status?: string;
      applied?: boolean;
      duplicate?: boolean;
      reconciliationRequired?: boolean;
      reasonCode?: string;
    };
    this.logger.log(
      `Webhook processed provider=${normalizedProvider} eventId=${this.maskIdentifier(event.eventId)} status=${this.safeLogValue(outcome.status)} applied=${outcome.applied ?? false} duplicate=${outcome.duplicate ?? false} reconciliationRequired=${outcome.reconciliationRequired ?? false} reasonCode=${this.safeLogValue(outcome.reasonCode)}`,
    );
    return result;
  }

  private async applyWalletTopUpEvent(
    manager: EntityManager,
    provider: string,
    event: PaymentWebhookEvent,
    topUp: WalletTopUpWebhookRow,
  ) {
    if (
      event.kind !== 'PAYMENT' ||
      event.amount !== topUp.amount ||
      event.currencyCode !== topUp.currency_code.trim()
    ) {
      return this.recordReconciliation(manager, {
        provider,
        event,
        reasonCode: 'WALLET_TOP_UP_AMOUNT_CURRENCY_MISMATCH',
        details: {
          topUpIntentId: topUp.id,
          expectedAmount: topUp.amount,
          receivedAmount: event.amount,
          expectedCurrency: topUp.currency_code.trim(),
          receivedCurrency: event.currencyCode,
        },
      });
    }

    if (topUp.status !== 'PENDING') {
      if (topUp.status === 'PAID' && event.status === 'SUCCEEDED') {
        await this.markEventProcessed(manager, provider, event.eventId);
        return {
          received: true,
          duplicate: false,
          applied: false,
          topUpIntentId: topUp.id,
          status: topUp.status,
        };
      }
      if (event.status === 'PENDING') {
        await this.markEventProcessed(manager, provider, event.eventId);
        return {
          received: true,
          duplicate: false,
          applied: false,
          topUpIntentId: topUp.id,
          status: topUp.status,
        };
      }
      return this.recordReconciliation(manager, {
        provider,
        event,
        reasonCode: 'WALLET_TOP_UP_TERMINAL_STATUS_CONFLICT',
        details: {
          topUpIntentId: topUp.id,
          storedStatus: topUp.status,
          receivedStatus: event.status,
        },
      });
    }

    if (event.status === 'PENDING') {
      await this.markEventProcessed(manager, provider, event.eventId);
      return {
        received: true,
        duplicate: false,
        applied: false,
        topUpIntentId: topUp.id,
        status: event.status,
      };
    }

    if (event.status === 'FAILED') {
      await manager.query(
        `UPDATE commerce.wallet_top_up_intents
         SET status = 'FAILED', updated_at = NOW()
         WHERE id = $1 AND status = 'PENDING'`,
        [topUp.id],
      );
    } else {
      await manager.query(
        `UPDATE commerce.wallet_top_up_intents
         SET status = 'PAID', completed_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND status = 'PENDING'`,
        [topUp.id],
      );
      await manager.query(
        `UPDATE commerce.wallet_accounts
         SET available_balance = available_balance + $2::bigint,
             updated_at = NOW()
         WHERE user_id = $1`,
        [topUp.user_id, topUp.amount],
      );
      await manager.query(
        `INSERT INTO commerce.wallet_ledger (
           user_id, amount, type, reference_type, reference_id,
           idempotency_key
         )
         VALUES ($1, $2, 'TOP_UP', 'WALLET_TOP_UP', $3, $4)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [topUp.user_id, topUp.amount, topUp.id, `wallet-top-up:${topUp.id}`],
      );
    }
    await this.markEventProcessed(manager, provider, event.eventId);
    return {
      received: true,
      duplicate: false,
      applied: true,
      topUpIntentId: topUp.id,
      status: event.status,
    };
  }

  private async applyRefundEvent(
    manager: EntityManager,
    event: PaymentWebhookEvent,
    payment: PaymentWebhookRow,
    order: LockedOrderRow,
    refund: RefundWebhookRow,
  ): Promise<boolean> {
    if (event.status === 'PENDING' || refund.status !== 'PENDING') {
      return false;
    }
    let nextOrderStatus = order.status;
    if (event.status === 'FAILED') {
      await manager.query(
        `UPDATE commerce.refunds
         SET status = 'FAILED', failure_code = $2,
             reconciliation_required = FALSE,
             completed_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [refund.id, event.failureCode],
      );
      await this.resolveRefundReconciliation(
        manager,
        payment.provider,
        refund.id,
        order.id,
        payment.paymentId,
      );
      if (order.status === 'CANCELLATION_PENDING') {
        const totals = (await manager.query(
          `SELECT COALESCE(SUM(amount), 0)::text AS refunded_amount
           FROM commerce.refunds
           WHERE order_id = $1 AND status = 'SUCCEEDED'`,
          [order.id],
        )) as Array<{ refunded_amount: string }>;
        const refunded = BigInt(totals[0].refunded_amount);
        const paymentStatus = refunded > 0n ? 'PARTIALLY_REFUNDED' : 'PAID';
        nextOrderStatus = refunded > 0n ? 'PARTIALLY_REFUNDED' : 'PAID';
        await manager.query(
          `UPDATE commerce.orders
           SET status = $2, payment_status = $3, updated_at = NOW()
           WHERE id = $1 AND status = 'CANCELLATION_PENDING'`,
          [order.id, nextOrderStatus, paymentStatus],
        );
      }
      await this.insertOrderHistory(
        manager,
        order.id,
        order.status,
        nextOrderStatus,
        'REFUND_FAILED',
        {
          refundId: refund.id,
          failureCode: event.failureCode,
          amount: event.amount,
          currencyCode: event.currencyCode,
        },
      );
      await this.insertRefundOutbox(manager, event, payment, refund.id);
      return true;
    }

    await manager.query(
      `UPDATE commerce.refunds
       SET status = 'SUCCEEDED', failure_code = NULL,
           reconciliation_required = FALSE,
           completed_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [refund.id],
    );
    await this.resolveRefundReconciliation(
      manager,
      payment.provider,
      refund.id,
      order.id,
      payment.paymentId,
    );
    const totals = (await manager.query(
      `SELECT COALESCE(SUM(amount), 0)::text AS refunded_amount
       FROM commerce.refunds
       WHERE order_id = $1 AND status = 'SUCCEEDED'`,
      [order.id],
    )) as Array<{ refunded_amount: string }>;
    const fullyRefunded =
      BigInt(totals[0].refunded_amount) >= BigInt(order.totalAmount);
    const nextPaymentStatus = fullyRefunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    nextOrderStatus =
      fullyRefunded && order.status === 'CANCELLATION_PENDING'
        ? 'CANCELLED'
        : fullyRefunded
          ? 'REFUNDED'
          : order.status;
    await manager.query(
      `UPDATE commerce.payments
       SET status = $2, updated_at = NOW()
       WHERE id = $1`,
      [payment.paymentId, nextPaymentStatus],
    );
    await manager.query(
      `UPDATE commerce.orders
       SET status = $2, payment_status = $3, updated_at = NOW()
       WHERE id = $1`,
      [order.id, nextOrderStatus, nextPaymentStatus],
    );
    await this.insertOrderHistory(
      manager,
      order.id,
      order.status,
      nextOrderStatus,
      'REFUND_SUCCEEDED',
      {
        refundId: refund.id,
        amount: event.amount,
        currencyCode: event.currencyCode,
      },
    );
    await this.insertRefundOutbox(manager, event, payment, refund.id);
    if (nextOrderStatus === 'CANCELLED') {
      await this.cancelCheckout(manager, payment);
    }
    return true;
  }

  private async cancelCheckout(
    manager: EntityManager,
    payment: PaymentWebhookRow,
  ): Promise<void> {
    if (!payment.checkoutSessionId) return;
    await manager.query(
      `UPDATE commerce.promotion_redemptions
       SET status = 'RELEASED', released_at = NOW()
       WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
      [payment.checkoutSessionId],
    );
    const rows = resultRows<{
      inventory_reservation_id: string | null;
      inventory_reservation_status: 'PENDING' | 'RESERVED' | 'RELEASED';
    }>(
      await manager.query(
        `UPDATE commerce.checkout_sessions
         SET status = 'CANCELLED', updated_at = NOW()
         WHERE id = $1 AND status IN ('OPEN', 'ORDER_CREATED')
         RETURNING inventory_reservation_id, inventory_reservation_status`,
        [payment.checkoutSessionId],
      ),
    );
    const reservationId = rows[0]?.inventory_reservation_id;
    if (reservationId && rows[0]?.inventory_reservation_status === 'RESERVED') {
      await manager.query(
        `UPDATE commerce.checkout_sessions
         SET inventory_reservation_status = 'RELEASED', updated_at = NOW()
         WHERE id = $1 AND inventory_reservation_status = 'RESERVED'`,
        [payment.checkoutSessionId],
      );
      await manager.query(
        `INSERT INTO commerce.outbox_events (
           id, event_type, aggregate_type, aggregate_id, payload
         )
         VALUES ($1, 'InventoryReleaseRequested',
                 'ORDER', $2, $3::jsonb)`,
        [
          randomUUID(),
          payment.orderId,
          JSON.stringify({
            orderId: payment.orderId,
            checkoutSessionId: payment.checkoutSessionId,
            reservationId,
          }),
        ],
      );
    }
  }

  private async commitCheckout(
    manager: EntityManager,
    payment: PaymentWebhookRow,
  ): Promise<void> {
    if (!payment.checkoutSessionId) return;
    await manager.query(
      `UPDATE commerce.promotion_redemptions
       SET status = 'COMMITTED', order_id = $2,
           committed_at = NOW(), redeemed_at = NOW()
       WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
      [payment.checkoutSessionId, payment.orderId],
    );
    const rows = resultRows<{ inventory_reservation_id: string | null }>(
      await manager.query(
        `UPDATE commerce.checkout_sessions
         SET status = 'ORDER_CREATED', updated_at = NOW()
         WHERE id = $1 AND status = 'OPEN'
         RETURNING inventory_reservation_id`,
        [payment.checkoutSessionId],
      ),
    );
    const reservationId = rows[0]?.inventory_reservation_id;
    if (reservationId) {
      await manager.query(
        `INSERT INTO commerce.outbox_events (
           id, event_type, aggregate_type, aggregate_id, payload
         )
         VALUES ($1, 'InventoryCommitRequested',
                 'ORDER', $2, $3::jsonb)`,
        [
          randomUUID(),
          payment.orderId,
          JSON.stringify({
            orderId: payment.orderId,
            checkoutSessionId: payment.checkoutSessionId,
            reservationId,
          }),
        ],
      );
    }
    await manager.query(
      `DELETE FROM commerce.cart_items cart_item
       USING commerce.checkout_sessions checkout
       WHERE checkout.id = $1
         AND cart_item.cart_id = checkout.cart_id
         AND (
           (
             checkout.pricing_snapshot ? 'selectedCartItemIds'
             AND cart_item.id::text IN (
               SELECT jsonb_array_elements_text(
                 checkout.pricing_snapshot->'selectedCartItemIds'
               )
             )
           )
           OR (
             NOT (checkout.pricing_snapshot ? 'selectedCartItemIds')
             AND cart_item.sku_id IN (
               SELECT line->>'skuId'
               FROM jsonb_array_elements(
                 checkout.pricing_snapshot->'lines'
               ) AS lines(line)
             )
           )
         )`,
      [payment.checkoutSessionId],
    );
  }

  private async recordReconciliation(
    manager: EntityManager,
    input: {
      provider: string;
      event: PaymentWebhookEvent;
      reasonCode: string;
      orderId?: string;
      paymentId?: string;
      refundId?: string;
      details: Record<string, unknown>;
    },
  ) {
    await manager.query(
      `UPDATE commerce.provider_events
       SET processing_status = 'FAILED', failure_message = $3
       WHERE provider = $1 AND provider_event_id = $2`,
      [input.provider, input.event.eventId, input.reasonCode],
    );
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
        input.event.kind === 'REFUND' ? 'REFUND_EVENT' : 'PAYMENT_EVENT',
        input.event.eventId,
        input.orderId ?? null,
        input.paymentId ?? null,
        input.refundId ?? null,
        input.reasonCode,
        JSON.stringify({
          eventType: input.event.eventType,
          orderId: input.event.orderId,
          paymentReference: input.event.paymentReference,
          refundReference: input.event.refundReference,
          ...input.details,
        }),
      ],
    );
    const orderId = input.orderId ?? input.event.orderId;
    if (orderId) {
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
            eventId: input.event.eventId,
            orderId,
            paymentId: input.paymentId ?? null,
            refundId: input.refundId ?? null,
            reasonCode: input.reasonCode,
          }),
        ],
      );
    }
    return {
      received: true,
      duplicate: false,
      applied: false,
      reconciliationRequired: true,
      reasonCode: input.reasonCode,
    };
  }

  private maskIdentifier(value: string | undefined): string {
    if (!value) return 'NONE';
    if (value.length <= 8) return '***';
    return `${value.slice(0, 4)}...${value.slice(-4)}`;
  }

  private safeLogValue(value: string | undefined): string {
    if (!value) return 'NONE';
    return value.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 128);
  }

  private safeErrorCode(error: unknown): string {
    if (error instanceof Error) return this.safeLogValue(error.name);
    return 'UNKNOWN';
  }

  private async markEventProcessed(
    manager: EntityManager,
    provider: string,
    eventId: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE commerce.provider_events
       SET processing_status = 'PROCESSED', processed_at = NOW()
       WHERE provider = $1 AND provider_event_id = $2`,
      [provider, eventId],
    );
  }

  private async resolveRefundReconciliation(
    manager: EntityManager,
    provider: string,
    refundId: string,
    orderId: string,
    paymentId: string,
  ): Promise<void> {
    const rows = resultRows<{ id: string }>(
      await manager.query(
        `UPDATE commerce.payment_reconciliations
         SET status = 'RESOLVED', resolved_at = NOW()
         WHERE provider = $1 AND source_type = 'REFUND_REQUEST'
           AND source_key = $2 AND status = 'OPEN'
         RETURNING id`,
        [provider, refundId],
      ),
    );
    if (rows.length === 0) return;
    await manager.query(
      `INSERT INTO commerce.outbox_events (
         id, event_type, aggregate_type, aggregate_id, payload
       )
       VALUES ($1, 'commerce.payment.reconciliation_resolved',
               'ORDER', $2, $3::jsonb)`,
      [randomUUID(), orderId, JSON.stringify({ orderId, paymentId, refundId })],
    );
  }

  private async insertOrderHistory(
    manager: EntityManager,
    orderId: string,
    previousStatus: string,
    newStatus: string,
    reasonCode: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO commerce.order_status_history (
         id, order_id, previous_status, new_status, reason_code, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        randomUUID(),
        orderId,
        previousStatus,
        newStatus,
        reasonCode,
        JSON.stringify(metadata),
      ],
    );
  }

  private async insertRefundOutbox(
    manager: EntityManager,
    event: PaymentWebhookEvent,
    payment: PaymentWebhookRow,
    refundId: string,
  ): Promise<void> {
    await this.insertOutboxEvent(manager, event, payment, {
      eventType:
        event.status === 'SUCCEEDED'
          ? 'commerce.refund.succeeded'
          : 'commerce.refund.failed',
      suffix: 'refund',
      payload: {
        eventId: event.eventId,
        paymentId: payment.paymentId,
        refundId,
        orderId: event.orderId,
        provider: payment.provider,
        status: event.status,
        amount: event.amount,
        currencyCode: event.currencyCode,
      },
    });
  }

  private async insertStatusHistory(
    manager: EntityManager,
    payment: PaymentWebhookRow,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO commerce.order_status_history (
         id, order_id, previous_status, new_status, reason_code, metadata
       )
       VALUES ($1, $2, $3, 'PAID', 'PAYMENT_SUCCEEDED', $4::jsonb)`,
      [
        randomUUID(),
        payment.orderId,
        payment.orderStatus,
        JSON.stringify({
          paymentId: payment.paymentId,
          provider: payment.provider,
        }),
      ],
    );
  }

  private async insertOutboxEvent(
    manager: EntityManager,
    _event: PaymentWebhookEvent,
    payment: PaymentWebhookRow,
    override?: {
      eventType: string;
      suffix: string;
      payload: Record<string, unknown>;
    },
  ): Promise<void> {
    const succeeded = _event.status === 'SUCCEEDED';
    const paymentItems = succeeded
      ? await manager.query(
          `SELECT sku_id AS "skuId", product_id AS "productId",
                  seller_id AS "sellerId", quantity,
                  line_total_amount AS "lineTotalAmount"
           FROM commerce.order_items
           WHERE order_id = $1`,
          [payment.orderId],
        )
      : [];
    await manager.query(
      `INSERT INTO commerce.outbox_events (
         id, event_type, aggregate_type, aggregate_id, payload
       )
       VALUES ($1, $2, 'ORDER', $3, $4::jsonb)`,
      [
        randomUUID(),
        override?.eventType ??
          (succeeded
            ? 'commerce.payment.succeeded'
            : 'commerce.payment.failed'),
        payment.orderId,
        JSON.stringify(
          override?.payload ?? {
            eventId: _event.eventId,
            paymentId: payment.paymentId,
            orderId: _event.orderId,
            checkoutSessionId: payment.checkoutSessionId,
            provider: payment.provider,
            status: _event.status,
            amount: _event.amount,
            currencyCode: _event.currencyCode,
            items: paymentItems,
          },
        ),
      ],
    );
    if (succeeded && _event.kind === 'PAYMENT') {
      const orders = (await manager.query(
        `SELECT o.buyer_user_id, p.payment_method
         FROM commerce.orders o
         JOIN commerce.payments p ON p.order_id=o.id
         WHERE o.id=$1 AND p.id=$2`,
        [payment.orderId, payment.paymentId],
      )) as Array<{ buyer_user_id: string; payment_method: string | null }>;
      if (orders[0]) {
        await manager.query(
          `INSERT INTO commerce.event_outbox (
             id,event_type,event_version,aggregate_id,payload
           ) VALUES ($1,'OrderPaid',1,$2,$3::jsonb)`,
          [
            randomUUID(),
            payment.orderId,
            JSON.stringify({
              orderId: payment.orderId,
              buyerId: orders[0].buyer_user_id,
              items: paymentItems,
              shippingAddress: payment.addressSnapshot,
              shippingFee: String(payment.shippingFee ?? 0),
              amount: _event.amount,
              currency: _event.currencyCode,
              paymentMethod: orders[0].payment_method ?? payment.provider,
              transactionRef: _event.paymentReference,
              paidAt: new Date().toISOString(),
            }),
          ],
        );
      }
    }
  }
}
