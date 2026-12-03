export type CheckoutPaymentMethod = "PAYOS" | "CASH_ON_DELIVERY";

export const PAYMENT_METHOD_LABELS: Record<CheckoutPaymentMethod, string> = {
  PAYOS: "Thanh toán trực tuyến",
  CASH_ON_DELIVERY: "Nhận hàng rồi thanh toán",
};

export interface CheckoutAddressForm {
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  district: string;
  city: string;
  postalCode: string;
  countryCode: string;
}

/** Mã giảm giá BE đã áp vào báo giá (mã người dùng nhập hoặc mã tốt nhất BE tự chọn). */
export interface CheckoutPromotion {
  id: string;
  code: string;
  scope: "PLATFORM" | "SHOP";
  shopId: string | null;
}

/** Số tiền dạng chuỗi số nguyên VND, đúng như BE trả về. */
export interface CheckoutPricing {
  currencyCode: string;
  subtotalAmount: string;
  discountAmount: string;
  totalAmount: string;
  promotion: CheckoutPromotion | null;
}

export interface DirectBuyIntent {
  skuId: string;
  quantity: number;
}

export interface CheckoutQuoteLine {
  skuId: string;
  quantity: number;
  unitPriceAmount: string;
  lineTotalAmount: string;
  productSnapshot: Record<string, unknown>;
}

export interface CheckoutQuote {
  checkoutSessionId: string;
  status: string;
  expiresAt: string;
  lines?: CheckoutQuoteLine[];
  pricing?: CheckoutPricing;
}

export interface CheckoutConfirmation {
  checkoutSessionId: string;
  orderId: string;
  status: string;
  paymentMethod: string;
  inventoryReservation?: unknown;
}

export interface PaymentIntent {
  paymentId: string;
  orderId: string;
  provider: string;
  providerReference?: string;
  status: string;
  amount: string;
  currencyCode: string;
  paymentMethod: string;
  maskedMetadata?: {
    paymentUrl?: string;
  };
}

/**
 * Trạng thái thanh toán của một đơn hàng.
 * Khớp với GET /orders/:orderId/payment-status của Commerce: máy chủ trả về
 * một đối tượng phẳng, không lồng đơn thanh toán bên trong.
 */
export interface PaymentStatus {
  orderId: string;
  paymentId: string | null;
  provider: string;
  providerReference: string | null;
  paymentMethod: string | null;
  attemptNumber: number | null;
  /** Trạng thái của lần thanh toán gần nhất. */
  status: string;
  orderStatus: string;
  paymentStatus: string;
  amount: string;
  currencyCode: string;
  failureCode: string | null;
  maskedMetadata?: Record<string, unknown>;
  paymentDeadline: string | null;
  paidAt: string | null;
}
