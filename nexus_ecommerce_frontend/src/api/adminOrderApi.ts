import type { AxiosResponse } from "axios";
import { commerceClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  AdminOrderDetail,
  AdminOrderFilters,
  AdminOrderPage,
  AdminOrderStatus,
  AdminPaymentStatus,
} from "../types/adminOrderType";

type AdminOrderQuery = {
  page: number;
  limit: number;
  status?: Exclude<AdminOrderStatus, "CANCELLATION_PENDING">;
  paymentStatus?: AdminPaymentStatus;
  orderNumber?: string;
  startDate?: string;
  endDate?: string;
};

function unwrap<T>(response: AxiosResponse<ApiEnvelope<T> | T>): T {
  const body = response.data;
  if (typeof body === "object" && body !== null && "data" in body) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}

function queryFromFilters(filters: AdminOrderFilters): AdminOrderQuery {
  const query: AdminOrderQuery = {
    page: filters.page,
    limit: filters.limit,
  };
  if (filters.status !== "ALL" && filters.status !== "CANCELLATION_PENDING") {
    query.status = filters.status;
  }
  if (filters.paymentStatus !== "ALL")
    query.paymentStatus = filters.paymentStatus;
  if (filters.search.trim()) query.orderNumber = filters.search.trim();
  if (filters.dateRange !== "ALL") {
    const end = new Date();
    const start = new Date(end);
    start.setDate(end.getDate() - (filters.dateRange === "7D" ? 6 : 29));
    query.startDate = start.toISOString();
    query.endDate = end.toISOString();
  }
  return query;
}

export function listAdminOrders(
  filters: AdminOrderFilters,
): Promise<AdminOrderPage> {
  return commerceClient
    .get<ApiEnvelope<AdminOrderPage> | AdminOrderPage>("/admin/orders", {
      params: queryFromFilters(filters),
    })
    .then(unwrap);
}

export function getAdminOrder(orderId: string): Promise<AdminOrderDetail> {
  return commerceClient
    .get<ApiEnvelope<AdminOrderDetail> | AdminOrderDetail>(
      `/admin/orders/${encodeURIComponent(orderId)}`,
    )
    .then(unwrap);
}

export function updateAdminOrderStatus(
  orderId: string,
  status: AdminOrderStatus,
  reason?: string,
): Promise<AdminOrderListItemLike> {
  return commerceClient
    .patch<ApiEnvelope<AdminOrderListItemLike> | AdminOrderListItemLike>(
      `/admin/orders/${encodeURIComponent(orderId)}/status`,
      { status, reason },
    )
    .then(unwrap);
}

export function cancelAdminOrder(orderId: string): Promise<unknown> {
  return commerceClient
    .post<ApiEnvelope<unknown> | unknown>(
      `/admin/orders/${encodeURIComponent(orderId)}/cancel`,
      undefined,
      { headers: { "Idempotency-Key": crypto.randomUUID() } },
    )
    .then(unwrap);
}

export function refundAdminOrder(
  orderId: string,
  reasonCode = "ADMIN_EXCEPTION",
  reason?: string,
): Promise<unknown> {
  return commerceClient
    .post<ApiEnvelope<unknown> | unknown>(
      `/admin/orders/${encodeURIComponent(orderId)}/refunds`,
      { reasonCode, reason },
      { headers: { "Idempotency-Key": crypto.randomUUID() } },
    )
    .then(unwrap);
}

type AdminOrderListItemLike = {
  id: string;
  status: AdminOrderStatus;
  paymentStatus: AdminPaymentStatus;
  updatedAt: string;
};
