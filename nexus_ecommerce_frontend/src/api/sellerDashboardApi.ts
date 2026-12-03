import type { AxiosResponse } from "axios";
import { commerceClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  SellerLowStock,
  SellerRecentOrders,
  SellerOrdersMetrics,
  SellerReportSummary,
  SellerSalesReport,
  SellerTopProducts,
} from "../types/sellerReportType";

function unwrap<T>(response: AxiosResponse<ApiEnvelope<T> | T>): T {
  const body = response.data;
  if (typeof body === "object" && body !== null && "data" in body) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}

export function getSellerDashboardSummary(): Promise<SellerReportSummary> {
  return commerceClient
    .get<ApiEnvelope<SellerReportSummary> | SellerReportSummary>(
      "/seller/dashboard/summary",
    )
    .then(unwrap);
}

export function getSellerDashboardSales(
  fromDate?: string,
  toDate?: string,
): Promise<SellerSalesReport> {
  return commerceClient
    .get<ApiEnvelope<SellerSalesReport> | SellerSalesReport>(
      "/seller/dashboard/sales",
      { params: { fromDate, toDate } },
    )
    .then(unwrap);
}

export function getSellerDashboardOrders(): Promise<SellerOrdersMetrics> {
  return commerceClient
    .get<ApiEnvelope<SellerOrdersMetrics> | SellerOrdersMetrics>(
      "/seller/dashboard/orders",
    )
    .then(unwrap);
}

export function getSellerDashboardTopProducts(): Promise<SellerTopProducts> {
  return commerceClient
    .get<ApiEnvelope<SellerTopProducts> | SellerTopProducts>(
      "/seller/dashboard/top-products",
    )
    .then(unwrap);
}

export function getSellerDashboardRecentOrders(): Promise<SellerRecentOrders> {
  return commerceClient
    .get<ApiEnvelope<SellerRecentOrders> | SellerRecentOrders>(
      "/seller/dashboard/recent-orders",
    )
    .then(unwrap);
}

export function getSellerDashboardLowStock(): Promise<SellerLowStock> {
  return commerceClient
    .get<ApiEnvelope<SellerLowStock> | SellerLowStock>(
      "/seller/dashboard/low-stock",
    )
    .then(unwrap);
}
