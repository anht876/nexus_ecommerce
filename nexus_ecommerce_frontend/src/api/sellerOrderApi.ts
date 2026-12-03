import type { AxiosResponse } from "axios";
import { commerceClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  SellerOrderDetail,
  SellerOrderInvoices,
  SellerOrderPage,
  SellerOrderPayments,
  SellerOrderQuery,
  SellerOrderStatistics,
} from "../types/sellerOrderType";
function unwrap<T>(response: AxiosResponse<ApiEnvelope<T> | T>): T {
  const body = response.data;
  if (typeof body === "object" && body !== null && "data" in body) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}
export async function listSellerOrders(
  query: SellerOrderQuery,
): Promise<SellerOrderPage> {
  return unwrap(
    await commerceClient.get<ApiEnvelope<SellerOrderPage> | SellerOrderPage>(
      "/seller/orders",
      { params: query },
    ),
  );
}
export async function getSellerOrderStatistics(): Promise<SellerOrderStatistics> {
  return unwrap(
    await commerceClient.get<
      ApiEnvelope<SellerOrderStatistics> | SellerOrderStatistics
    >("/seller/orders/statistics"),
  );
}
export async function getSellerOrder(id: string): Promise<SellerOrderDetail> {
  return unwrap(
    await commerceClient.get<
      ApiEnvelope<SellerOrderDetail> | SellerOrderDetail
    >(`/seller/orders/${encodeURIComponent(id)}`),
  );
}
export async function getSellerOrderPayment(
  id: string,
): Promise<SellerOrderPayments> {
  return unwrap(
    await commerceClient.get<
      ApiEnvelope<SellerOrderPayments> | SellerOrderPayments
    >(`/seller/orders/${encodeURIComponent(id)}/payment`),
  );
}
export async function getSellerOrderInvoices(
  id: string,
): Promise<SellerOrderInvoices> {
  return unwrap(
    await commerceClient.get<
      ApiEnvelope<SellerOrderInvoices> | SellerOrderInvoices
    >(`/seller/orders/${encodeURIComponent(id)}/invoices`),
  );
}
