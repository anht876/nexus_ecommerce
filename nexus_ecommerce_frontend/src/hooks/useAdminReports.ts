import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getAdminDailyReport,
  getAdminReportEvents,
  getAdminReportOverview,
} from "../api/adminReportApi";
import type {
  AdminDailyReportRow,
  AdminEventsResponse,
  AdminOverviewResponse,
  AdminReportData,
  AdminReportFilters,
  AdminReportKpi,
  AdminOrderStatusRow,
} from "../types/adminReportType";

const initialFilters: AdminReportFilters = {
  range: "14D",
  dimension: "OVERALL",
  dimensionValue: "ALL",
  status: "ALL",
};

function getDateRange(range: AdminReportFilters["range"]): {
  fromDate: string;
  toDate: string;
} {
  const to = new Date();
  const days = range === "7D" ? 6 : range === "30D" ? 29 : 13;
  const from = new Date(to);
  from.setDate(to.getDate() - days);

  const formatDate = (date: Date) => date.toISOString().slice(0, 10);
  return { fromDate: formatDate(from), toDate: formatDate(to) };
}

function formatVnd(value: string): string {
  try {
    return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} đ`;
  } catch {
    return "—";
  }
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("vi-VN").format(value);
}

function createKpis(overview: AdminOverviewResponse): AdminReportKpi[] {
  const metrics = overview.metrics;
  return [
    {
      id: "gmv",
      label: "Tổng giá trị giao dịch",
      value: formatVnd(metrics.gmvAmount),
      change: "—",
      positive: true,
      description: "Trong kỳ đang chọn",
    },
    {
      id: "orders",
      label: "Tổng đơn hàng",
      value: formatNumber(metrics.orderCount),
      change: "—",
      positive: true,
      description: "Đơn phát sinh trong kỳ",
    },
    {
      id: "netRevenue",
      label: "Doanh thu ròng",
      value: formatVnd(metrics.netRevenueAmount),
      change: "—",
      positive: true,
      description: "Sau phí và hoàn tiền",
    },
    {
      id: "refunds",
      label: "Giá trị hoàn tiền",
      value: formatVnd(metrics.refundedAmount),
      change: "—",
      positive: true,
      description: `${formatNumber(metrics.refunds.count)} lượt hoàn tiền`,
    },
  ];
}

function createStatuses(
  statusCounts: Record<string, number>,
): AdminOrderStatusRow[] {
  const styles: Record<string, AdminOrderStatusRow["tone"]> = {
    PAID: "emerald",
    PENDING_PAYMENT: "amber",
    REFUNDED: "rose",
    CANCELLED: "indigo",
  };
  const labels: Record<string, string> = {
    PAID: "Đã thanh toán",
    PENDING_PAYMENT: "Chờ thanh toán",
    REFUNDED: "Đã hoàn tiền",
    CANCELLED: "Đã hủy",
  };

  return Object.entries(statusCounts).map(([status, count]) => ({
    label: labels[status] || status,
    count,
    tone: styles[status] || "indigo",
  }));
}

function getEventText(event: AdminEventsResponse["data"][number]): {
  action: string;
  actor: string;
  target: string;
} {
  const payload = event.payload || {};
  const actor = String(payload.email || payload.actorEmail || "Ẩn danh");
  const target = event.aggregateId || "Không xác định";
  return {
    action: event.eventType,
    actor,
    target,
  };
}

function buildData(
  overview: AdminOverviewResponse,
  daily: AdminDailyReportRow[],
  events: AdminEventsResponse["data"],
): AdminReportData {
  return {
    overview,
    daily,
    events,
    kpis: createKpis(overview),
    statuses: createStatuses(overview.metrics.orderStatusCounts),
    updatedAt: new Intl.DateTimeFormat("vi-VN", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date()),
  };
}

export function useAdminReports() {
  const [filters, setFilters] = useState<AdminReportFilters>(initialFilters);
  const [data, setData] = useState<AdminReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let active = true;
    const { fromDate, toDate } = getDateRange(filters.range);
    const query = {
      fromDate,
      toDate,
      dimensionType: filters.dimension,
      dimensionValue: filters.dimensionValue,
      ...(filters.status !== "ALL" ? { status: filters.status } : {}),
      currency: "VND" as const,
      page: 1,
      limit: 100,
    };

    setLoading(true);
    setError(null);
    Promise.all([
      getAdminReportOverview(query),
      getAdminDailyReport(query),
      getAdminReportEvents({ ...query, limit: 20 }),
    ])
      .then(([overview, daily, events]) => {
        if (!active) return;
        setData(buildData(overview, daily.data, events.data));
      })
      .catch((requestError) => {
        if (!active) return;
        setData(null);
        setError(requestError);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [filters, refreshToken]);

  const updateFilters = useCallback((patch: Partial<AdminReportFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
  }, []);

  const refresh = useCallback(() => {
    setRefreshToken((current) => current + 1);
  }, []);

  const eventRows = useMemo(
    () =>
      data?.events.map((event) => ({
        ...event,
        ...getEventText(event),
        result: "Đã ghi nhận" as const,
      })) || [],
    [data],
  );

  return {
    data,
    eventRows,
    filters,
    loading,
    error,
    updateFilters,
    refresh,
  };
}
