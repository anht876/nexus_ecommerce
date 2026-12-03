import type { AxiosResponse } from "axios";
import { commerceClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  AdminDailyResponse,
  AdminEventsResponse,
  AdminOverviewResponse,
  AdminReportFilters,
} from "../types/adminReportType";

type AdminReportQuery = {
  fromDate: string;
  toDate: string;
  dimensionType: AdminReportFilters["dimension"];
  dimensionValue: string;
  status?: Exclude<AdminReportFilters["status"], "ALL">;
  currency: "VND";
  page?: number;
  limit?: number;
};

function unwrap<T>(response: AxiosResponse<ApiEnvelope<T> | T>): T {
  const body = response.data;
  if (
    typeof body === "object" &&
    body !== null &&
    "data" in body &&
    !("pagination" in body) &&
    ("meta" in body || "error" in body)
  ) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}

export function getAdminReportOverview(
  query: AdminReportQuery,
): Promise<AdminOverviewResponse> {
  return commerceClient
    .get<ApiEnvelope<AdminOverviewResponse> | AdminOverviewResponse>(
      "/admin/reports/overview",
      { params: query },
    )
    .then(unwrap);
}

export function getAdminDailyReport(
  query: AdminReportQuery,
): Promise<AdminDailyResponse> {
  return commerceClient
    .get<ApiEnvelope<AdminDailyResponse> | AdminDailyResponse>(
      "/admin/reports/daily",
      { params: query },
    )
    .then(unwrap);
}

export function getAdminReportEvents(
  query: AdminReportQuery,
): Promise<AdminEventsResponse> {
  return commerceClient
    .get<ApiEnvelope<AdminEventsResponse> | AdminEventsResponse>(
      "/admin/reports/events",
      { params: query },
    )
    .then(unwrap);
}
