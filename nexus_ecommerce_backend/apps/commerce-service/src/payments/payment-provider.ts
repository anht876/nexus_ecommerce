export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export type PaymentIntentStatus = 'PENDING' | 'FAILED';

export interface MaskedPaymentMetadata {
  brand?: string;
  maskedAccount?: string;
  paymentUrl?: string;
  qrCode?: string;
}

export type ProviderPaymentLinkStatus =
  | 'PENDING'
  | 'CANCELLED'
  | 'UNDERPAID'
  | 'PAID'
  | 'EXPIRED'
  | 'PROCESSING'
  | 'FAILED';

export interface ProviderPaymentLink {
  orderCode: number;
  status: ProviderPaymentLinkStatus;
  amount: number;
  amountPaid: number;
  amountRemaining: number;
  createdAt: string;
}

export interface CreatePaymentIntentRequest {
  paymentId: string;
  orderId: string;
  amount: string;
  currencyCode: string;
  paymentMethod: string;
  idempotencyKey: string;
}

export interface CreatePaymentIntentResult {
  providerReference?: string;
  status: PaymentIntentStatus;
  failureCode?: string;
  maskedMetadata?: MaskedPaymentMetadata;
}

export type PaymentWebhookStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED';

export interface PaymentWebhookEvent {
  eventId: string;
  eventType: string;
  kind: 'PAYMENT' | 'REFUND';
  paymentReference: string;
  refundReference?: string;
  orderId: string;
  amount: string;
  currencyCode: string;
  status: PaymentWebhookStatus;
  failureCode?: string;
}

export interface PaymentProvider {
  readonly name: string;
  createIntent(
    request: CreatePaymentIntentRequest,
  ): Promise<CreatePaymentIntentResult>;
  createRefund(request: CreateRefundRequest): Promise<CreateRefundResult>;
  getPaymentLink?(orderCode: number): Promise<ProviderPaymentLink>;
  cancelPaymentLink?(
    orderCode: number,
    reason?: string,
  ): Promise<ProviderPaymentLink>;
  verifyWebhookSignature(
    rawBody: Buffer,
    signature: string | undefined,
    timestamp: string | undefined,
    secret: string,
  ): boolean | Promise<boolean>;
  parseWebhook(rawBody: Buffer): PaymentWebhookEvent;
}

export interface CreateRefundRequest {
  refundId: string;
  paymentId: string;
  providerPaymentReference: string;
  orderId: string;
  amount: string;
  currencyCode: string;
  reasonCode: string;
  idempotencyKey: string;
}

export interface CreateRefundResult {
  providerRefundReference?: string;
  status: 'PENDING' | 'FAILED';
  failureCode?: string;
}

export type PaymentProviderErrorCode =
  'PAYMENT_PROVIDER_TIMEOUT' | 'PAYMENT_PROVIDER_UNAVAILABLE';

export class PaymentProviderError extends Error {
  constructor(readonly code: PaymentProviderErrorCode) {
    super(code);
    this.name = 'PaymentProviderError';
  }
}
