import type { AxiosResponse } from "axios";
import { commerceClient } from "./axiosConfig";
import { submitTransactionRating } from "./reputationApi";
import type { ApiEnvelope } from "../types/apiType";
import type { BuyerOrderDetail, BuyerOrderSummary } from "../types/orderType";
import type { BuyerPaymentMethod } from "../types/paymentType";
import { productImageFallback } from "../commerce/productImages";
import type {
  BuyerOrderDetailPayload,
  BuyerOrderInvoice,
  BuyerOrderInvoicePayload,
  BuyerPaymentIntentPayload,
  BuyerOrderListPayload,
  BuyerOrderListQuery,
  BuyerOrderListResponse,
} from "../types/orderApiType";

function unwrap<T>(payload: T | ApiEnvelope<T>): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    const data = (payload as ApiEnvelope<T>).data;
    if (data !== undefined) return data;
  }
  return payload as T;
}

function idempotencyKey(orderId: string): string {
  const storageKey = `nexus:payment-intent:${orderId}`;
  try {
    const stored = sessionStorage.getItem(storageKey);
    if (stored) return stored;
    const key =
      globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    sessionStorage.setItem(storageKey, key);
    return key;
  } catch {
    return orderId;
  }
}

function numberValue(value: unknown, field: string): number {
  if (value === null || value === undefined || value === "") {
    throw new Error(`BUYER_ORDER_INVALID_${field.toUpperCase()}`);
  }
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    throw new Error(`BUYER_ORDER_INVALID_${field.toUpperCase()}`);
  }
  return amount;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`BUYER_ORDER_INVALID_${field.toUpperCase()}`);
  }
  return value;
}

function copyAddress(address: BuyerOrderDetail["shippingAddress"] | undefined) {
  return {
    recipientName: stringValue(address?.recipientName),
    phone: stringValue(address?.phone),
    addressLine: stringValue(address?.addressLine),
    ward: address?.ward,
    district: address?.district,
    city: stringValue(address?.city),
  };
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function nullableDateValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function statusValue(value: unknown): BuyerOrderSummary["status"] {
  switch (value) {
    case "PENDING_PAYMENT":
    case "PAID":
    case "PROCESSING":
    case "SHIPPING":
    case "DELIVERED":
    case "CANCELLED":
    case "REFUND_PENDING":
    case "REFUNDED":
      return value;
    default:
      throw new Error("BUYER_ORDER_INVALID_STATUS");
  }
}

function paymentStatusValue(
  value: unknown,
): BuyerOrderSummary["paymentStatus"] {
  switch (value) {
    case "UNPAID":
    case "PAID":
    case "REFUND_PENDING":
    case "REFUNDED":
    case "CANCELLED":
      return value;
    default:
      throw new Error("BUYER_ORDER_INVALID_PAYMENT_STATUS");
  }
}

function normalizePaymentMethod(value: unknown): BuyerPaymentMethod | string {
  if (value === "COD") return "CASH_ON_DELIVERY";
  if (
    value === "BANK_TRANSFER_QR" ||
    value === "VNPAY_WALLET" ||
    value === "CREDIT_CARD"
  ) {
    return "PAYOS";
  }
  return stringValue(value, "UNKNOWN");
}

function normalizeSummary(value: unknown): BuyerOrderSummary {
  if (!value || typeof value !== "object") {
    throw new Error("BUYER_ORDER_INVALID_SUMMARY");
  }
  const order = value as BuyerOrderSummary;
  const paymentMethod = normalizePaymentMethod(order.paymentMethod);
  return {
    ...order,
    id: requiredString(order.id, "id"),
    orderCode: requiredString(order.orderCode, "order_code"),
    paymentDeadline: nullableDateValue(order.paymentDeadline),
    status: statusValue(order.status),
    paymentStatus: paymentStatusValue(order.paymentStatus),
    paymentMethod,
    paymentLabel:
      paymentMethod === "PAYOS"
        ? "Thanh toán trực tuyến"
        : paymentMethod === "CASH_ON_DELIVERY"
          ? "Nhận hàng rồi thanh toán"
          : stringValue(order.paymentLabel, "Thanh toán"),
    shippingFee: numberValue(order.shippingFee, "shipping_fee"),
    itemCount: numberValue(order.itemCount, "item_count"),
    totalAmount: numberValue(order.totalAmount, "total_amount"),
    thumbnailUrl:
      stringValue(order.thumbnailUrl) ||
      stringValue(order.previewItems?.[0]?.imageUrl) ||
      productImageFallback(order.firstProductName, order.sellerName),
    sellerName: stringValue(order.sellerName, "Người bán"),
    firstProductName: stringValue(order.firstProductName, "Sản phẩm"),
    previewItems: Array.isArray(order.previewItems)
      ? order.previewItems.map((item) => ({
          ...item,
          id: stringValue(item.id),
          productName: stringValue(item.productName, "Sản phẩm"),
          imageUrl:
            stringValue(item.imageUrl) ||
            productImageFallback(item.productName, item.variant),
          quantity: numberValue(item.quantity, "item_quantity"),
          unitPrice: numberValue(item.unitPrice, "item_unit_price"),
        }))
      : [],
  };
}

function normalizeDetail(value: unknown): BuyerOrderDetail {
  if (!value || typeof value !== "object") {
    throw new Error("BUYER_ORDER_INVALID_DETAIL");
  }
  const order = value as BuyerOrderDetail;
  const summary = normalizeSummary(order);
  return {
    ...order,
    ...summary,
    items: Array.isArray(order.items)
      ? order.items.map((item) => ({
          ...item,
          id: stringValue(item.id),
          productName: stringValue(item.productName, "Sản phẩm"),
          imageUrl:
            stringValue(item.imageUrl) ||
            productImageFallback(item.productName, item.variant),
          quantity: numberValue(item.quantity, "item_quantity"),
          unitPrice: numberValue(item.unitPrice, "item_unit_price"),
          lineTotal: numberValue(item.lineTotal, "item_line_total"),
          sellerName: stringValue(item.sellerName, summary.sellerName),
        }))
      : [],
    subtotal: numberValue(order.subtotal, "subtotal"),
    discountAmount: numberValue(order.discountAmount, "discount_amount"),
    shippingAddress: copyAddress(order.shippingAddress),
    statusHistory: Array.isArray(order.statusHistory)
      ? order.statusHistory
      : [],
  };
}

function unwrapList(
  response: AxiosResponse<BuyerOrderListPayload>,
): BuyerOrderListResponse {
  const body = unwrap(response.data);
  if (!body || !Array.isArray(body.items) || !body.meta) {
    throw new Error("BUYER_ORDER_INVALID_LIST_RESPONSE");
  }
  return {
    ...body,
    items: body.items.map(normalizeSummary),
  } satisfies BuyerOrderListResponse;
}

function unwrapDetail(
  response: AxiosResponse<BuyerOrderDetailPayload>,
): BuyerOrderDetail {
  return normalizeDetail(unwrap(response.data));
}

function unwrapInvoice(response: AxiosResponse<BuyerOrderInvoicePayload>) {
  const invoice = unwrap(response.data);
  return {
    ...invoice,
    totalAmount: numberValue(invoice.totalAmount, "invoice_total_amount"),
  } satisfies BuyerOrderInvoice;
}

function isNotFound(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "status" in error &&
    error.status === 404
  );
}

export function getOrders(
  query: BuyerOrderListQuery,
): Promise<BuyerOrderListResponse> {
  return commerceClient
    .get<BuyerOrderListPayload>("/orders", {
      params: query,
      paramsSerializer: { indexes: null },
    })
    .then(unwrapList);
}

export function getOrderById(
  orderId: string,
): Promise<BuyerOrderDetail | null> {
  return commerceClient
    .get<BuyerOrderDetailPayload>(`/orders/${encodeURIComponent(orderId)}`)
    .then(unwrapDetail)
    .catch((error: unknown) => {
      if (isNotFound(error)) return null;
      return Promise.reject(error);
    });
}

export function cancelOrder(orderId: string, _reason: string): Promise<void> {
  return commerceClient
    .post<ApiEnvelope<unknown> | unknown>(
      `/orders/${encodeURIComponent(orderId)}/cancel`,
      {},
      { headers: { "Idempotency-Key": idempotencyKey(orderId) } },
    )
    .then(() => undefined);
}

export function completePayment(
  orderId: string,
  paymentMethod: BuyerPaymentMethod,
): Promise<BuyerOrderDetail> {
  const endpoint =
    paymentMethod === "CASH_ON_DELIVERY"
      ? `/orders/${encodeURIComponent(orderId)}/cash-on-delivery/confirm`
      : `/orders/${encodeURIComponent(orderId)}/payment-intents`;
  const payload = paymentMethod === "PAYOS" ? { paymentMethod: "PAYOS" } : {};

  return commerceClient
    .post<BuyerPaymentIntentPayload | unknown>(endpoint, payload, {
      headers: { "Idempotency-Key": idempotencyKey(orderId) },
    })
    .then((response) => {
      if (paymentMethod !== "PAYOS") return null;
      const intent = unwrap(response.data as BuyerPaymentIntentPayload);
      const paymentUrl = intent.maskedMetadata?.paymentUrl;
      if (!paymentUrl) {
        throw new Error("Không thể mở cổng thanh toán. Vui lòng thử lại.");
      }
      window.location.assign(paymentUrl);
      return null;
    })
    .then(() => getOrderById(orderId))
    .then((detail) => {
      if (!detail) throw new Error("Không tìm thấy đơn hàng.");
      return detail;
    });
}

export function submitRating(
  orderId: string,
  rating: number,
  comment?: string,
): Promise<BuyerOrderDetail> {
  return submitTransactionRating("ORDER", orderId, rating, comment)
    .then(() => getOrderById(orderId))
    .then((detail) => {
      if (!detail) throw new Error("Không tìm thấy đơn hàng.");
      return detail;
    });
}

export function getInvoiceByOrder(
  orderId: string,
): Promise<BuyerOrderInvoice | null> {
  return commerceClient
    .get<BuyerOrderInvoicePayload>(
      `/orders/${encodeURIComponent(orderId)}/invoices`,
    )
    .then(unwrapInvoice)
    .catch((error: unknown) => {
      if (isNotFound(error)) return null;
      return Promise.reject(error);
    });
}

export function generateInvoice(orderId: string): Promise<BuyerOrderInvoice> {
  return commerceClient
    .post<BuyerOrderInvoicePayload>(
      `/orders/${encodeURIComponent(orderId)}/invoices`,
      {},
      { headers: { "Idempotency-Key": idempotencyKey(orderId) } },
    )
    .then(unwrapInvoice);
}
