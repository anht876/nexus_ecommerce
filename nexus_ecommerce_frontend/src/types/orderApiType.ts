import type { ApiEnvelope } from "./apiType";
import type { BuyerOrderDetail, BuyerOrderSummary } from "./orderType";
import type { PaymentIntent } from "./checkoutType";

export interface BuyerOrderListQuery {
  page: number;
  limit?: number;
  status?: string[];
  startDate?: string;
  endDate?: string;
  sort: "NEWEST" | "OLDEST" | "AMOUNT_DESC" | "AMOUNT_ASC";
}

export interface BuyerOrderListResponse {
  items: BuyerOrderSummary[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface BuyerOrderInvoice {
  id: string;
  invoiceNumber: string;
  status: string;
  currencyCode: string;
  totalAmount: number | string;
  storageReference: string | null;
  downloadUrl: string | null;
  generatedAt: string | null;
  issuedAt: string | null;
  createdAt: string;
}

export type BuyerOrderListPayload =
  BuyerOrderListResponse | ApiEnvelope<BuyerOrderListResponse>;

export type BuyerOrderDetailPayload =
  BuyerOrderDetail | ApiEnvelope<BuyerOrderDetail>;

export type BuyerOrderInvoicePayload =
  BuyerOrderInvoice | ApiEnvelope<BuyerOrderInvoice>;

export type BuyerPaymentIntentPayload =
  PaymentIntent | ApiEnvelope<PaymentIntent>;
