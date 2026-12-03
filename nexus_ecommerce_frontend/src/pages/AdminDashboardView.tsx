import React, { useMemo, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Download,
  RefreshCw,
  ShoppingCart,
  WalletCards,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { useAdminReports } from "../hooks/useAdminReports";
import type {
  AdminReportDimension,
  AdminReportRange,
  AdminReportStatus,
} from "../types/adminReportType";

const rangeOptions: Array<{ value: AdminReportRange; label: string }> = [
  { value: "7D", label: "7 ngày qua" },
  { value: "14D", label: "14 ngày qua" },
  { value: "30D", label: "30 ngày qua" },
];

const dimensionOptions: Array<{
  value: AdminReportDimension;
  label: string;
}> = [
  { value: "OVERALL", label: "Toàn sàn" },
  { value: "SHOP", label: "Theo người bán" },
  { value: "CATEGORY", label: "Theo danh mục" },
];

const statusOptions: Array<{ value: AdminReportStatus; label: string }> = [
  { value: "ALL", label: "Tất cả trạng thái" },
  { value: "PAID", label: "Đã thanh toán" },
  { value: "PENDING_PAYMENT", label: "Chờ thanh toán" },
  { value: "REFUNDED", label: "Đã hoàn tiền" },
];

const kpiIcons = {
  gmv: WalletCards,
  orders: ShoppingCart,
  netRevenue: BarChart3,
  refunds: ArrowDownRight,
};

const kpiIconStyles = {
  gmv: "bg-indigo-50 text-indigo-600",
  orders: "bg-sky-50 text-sky-600",
  netRevenue: "bg-emerald-50 text-emerald-600",
  refunds: "bg-amber-50 text-amber-600",
};

const statusBarStyles = {
  indigo: "bg-indigo-600",
  amber: "bg-amber-500",
  emerald: "bg-emerald-500",
  rose: "bg-rose-500",
};

function formatEventDate(value: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function RevenueChart({
  rows,
}: {
  rows: Array<{ label: string; revenue: number; orders: number }>;
}) {
  const maxRevenue = Math.max(...rows.map((row) => row.revenue), 1);
  const maxOrders = Math.max(...rows.map((row) => row.orders), 1);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-4" aria-label="Chú thích biểu đồ">
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" />
            Doanh thu
          </span>
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
            Đơn hàng
          </span>
        </div>
        <span>Đơn vị: VND / đơn</span>
      </div>

      <div className="grid grid-cols-[repeat(14,minmax(24px,1fr))] items-end gap-2 overflow-x-auto pb-1 sm:gap-3">
        {rows.map((row) => (
          <div
            key={row.label}
            className="group flex min-w-6 flex-col items-center gap-2"
            title={`${row.label}: ${row.revenue.toLocaleString("vi-VN")} đ, ${row.orders} đơn`}
          >
            <div className="flex h-52 w-full items-end justify-center gap-1 border-b border-slate-200">
              <div
                className="w-2.5 rounded-t bg-indigo-600 transition-all group-hover:bg-indigo-700 sm:w-3"
                style={{
                  height: `${Math.max(8, (row.revenue / maxRevenue) * 100)}%`,
                }}
                aria-label={`${row.label}: ${row.revenue.toLocaleString("vi-VN")} đồng`}
              />
              <div
                className="w-2.5 rounded-t bg-sky-400 transition-all group-hover:bg-sky-500 sm:w-3"
                style={{
                  height: `${Math.max(8, (row.orders / maxOrders) * 100)}%`,
                }}
                aria-label={`${row.label}: ${row.orders} đơn hàng`}
              />
            </div>
            <span className="text-[10px] font-medium text-slate-500">
              {row.label}
            </span>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-100">
        <table className="min-w-full text-left text-xs">
          <caption className="sr-only">Bảng số liệu theo ngày</caption>
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-2 font-semibold">Ngày</th>
              <th className="px-3 py-2 text-right font-semibold">Doanh thu</th>
              <th className="px-3 py-2 text-right font-semibold">Đơn hàng</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700">
            {rows.map((row) => (
              <tr key={`${row.label}-row`}>
                <td className="px-3 py-2">{row.label}</td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">
                  {row.revenue.toLocaleString("vi-VN")} đ
                </td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">
                  {row.orders}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const AdminDashboardView: React.FC = () => {
  const { data, eventRows, filters, loading, error, updateFilters, refresh } =
    useAdminReports();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const maxStatusCount = Math.max(
    ...(data?.statuses.map((item) => item.count) || [0]),
    1,
  );
  const periodLabel = useMemo(
    () => rangeOptions.find((item) => item.value === filters.range)?.label,
    [filters.range],
  );

  const handleRefresh = () => {
    setIsRefreshing(true);
    refresh();
    window.setTimeout(() => setIsRefreshing(false), 350);
  };

  const formatMetricNumber = (value: string): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">
            <Activity className="h-4 w-4" />
            Tổng quan vận hành
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Dashboard & báo cáo
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi sức khỏe hoạt động kinh doanh toàn sàn.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
            <Activity className="h-3.5 w-3.5" />
            Dữ liệu trực tiếp
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing}
            aria-label="Làm mới số liệu"
          >
            <RefreshCw className={isRefreshing ? "animate-spin" : ""} />
            Làm mới
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled
            title="Tính năng đang được hoàn thiện"
          >
            <Download />
            Xuất báo cáo
          </Button>
        </div>
      </header>

      <section
        aria-label="Bộ lọc báo cáo"
        className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-end"
      >
        <label className="flex min-w-44 flex-1 flex-col gap-1.5 text-xs font-semibold text-slate-600">
          Khoảng thời gian
          <span className="relative">
            <select
              value={filters.range}
              onChange={(event) =>
                updateFilters({ range: event.target.value as AdminReportRange })
              }
              className="h-10 w-full appearance-none rounded-md border border-slate-200 bg-white px-3 pr-9 text-sm font-medium text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            >
              {rangeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-400" />
          </span>
        </label>
        <label className="flex min-w-44 flex-1 flex-col gap-1.5 text-xs font-semibold text-slate-600">
          Phạm vi dữ liệu
          <span className="relative">
            <select
              value={filters.dimension}
              onChange={(event) =>
                updateFilters({
                  dimension: event.target.value as AdminReportDimension,
                })
              }
              className="h-10 w-full appearance-none rounded-md border border-slate-200 bg-white px-3 pr-9 text-sm font-medium text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            >
              {dimensionOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-400" />
          </span>
        </label>
        <label className="flex min-w-44 flex-1 flex-col gap-1.5 text-xs font-semibold text-slate-600">
          Trạng thái đơn
          <span className="relative">
            <select
              value={filters.status}
              onChange={(event) =>
                updateFilters({
                  status: event.target.value as AdminReportStatus,
                })
              }
              className="h-10 w-full appearance-none rounded-md border border-slate-200 bg-white px-3 pr-9 text-sm font-medium text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            >
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-400" />
          </span>
        </label>
        <label className="flex min-w-44 flex-1 flex-col gap-1.5 text-xs font-semibold text-slate-600">
          Mã phạm vi
          <Input
            value={filters.dimensionValue}
            onChange={(event) =>
              updateFilters({ dimensionValue: event.target.value || "ALL" })
            }
            placeholder="ALL"
            aria-label="Mã phạm vi báo cáo"
          />
        </label>
        <p className="pb-2 text-xs text-slate-400 lg:ml-auto">
          VND · {loading ? "Đang tải" : `Cập nhật ${data?.updatedAt || "—"}`}
        </p>
      </section>

      {Boolean(error) && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span>Không tải được báo cáo. Vui lòng thử lại.</span>
          <Button variant="outline" size="sm" onClick={refresh}>
            Thử lại
          </Button>
        </div>
      )}

      <section aria-labelledby="kpi-heading">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="kpi-heading" className="text-sm font-bold text-slate-900">
            Chỉ số chính
          </h2>
          <span className="text-xs text-slate-400">{periodLabel}</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {loading && !data ? (
            <div className="col-span-full rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Đang tải số liệu...
            </div>
          ) : data ? (
            data.kpis.map((kpi) => {
              const Icon = kpiIcons[kpi.id];
              return (
                <article
                  key={kpi.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-500">
                        {kpi.label}
                      </p>
                      <p className="mt-2 text-2xl font-bold tracking-tight text-slate-950">
                        {kpi.value}
                      </p>
                    </div>
                    <span
                      className={`rounded-lg p-2.5 ${kpiIconStyles[kpi.id]}`}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                  </div>
                  <div className="mt-4 flex items-center gap-1.5 text-xs">
                    {kpi.positive ? (
                      <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5 text-rose-600" />
                    )}
                    <span className="font-bold text-emerald-700">
                      {kpi.change}
                    </span>
                    <span className="text-slate-400">{kpi.description}</span>
                  </div>
                </article>
              );
            })
          ) : null}
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(280px,0.8fr)]">
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-5 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-bold text-slate-900">
                Doanh thu và đơn hàng
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Xu hướng theo ngày trong {periodLabel?.toLowerCase()}.
              </p>
            </div>
            <span className="text-xs font-medium text-slate-400">
              Di chuột lên cột để xem chi tiết
            </span>
          </div>
          {data ? (
            <RevenueChart
              rows={data.daily.map((row) => ({
                label: row.metricDate.slice(5),
                revenue: formatMetricNumber(row.gmvAmount),
                orders: row.orderCount,
              }))}
            />
          ) : (
            <p className="rounded-lg bg-slate-50 p-8 text-center text-sm text-slate-500">
              Chưa có dữ liệu biểu đồ.
            </p>
          )}
        </article>

        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-5">
            <h2 className="font-bold text-slate-900">Trạng thái đơn hàng</h2>
            <p className="mt-1 text-xs text-slate-500">
              Phân bổ đơn trong kỳ đang chọn.
            </p>
          </div>
          <div className="space-y-5">
            {data?.statuses.map((item) => (
              <div key={item.label}>
                <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium text-slate-600">
                    {item.label}
                  </span>
                  <span className="font-bold tabular-nums text-slate-900">
                    {item.count}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${statusBarStyles[item.tone]}`}
                    style={{ width: `${(item.count / maxStatusCount) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-8 flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Tỷ lệ thanh toán thành công đang ở mức tốt.
          </div>
        </article>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-2 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <h2 className="font-bold text-slate-900">Hoạt động gần đây</h2>
            <p className="mt-1 text-xs text-slate-500">
              Nhật ký hoạt động đã ẩn thông tin riêng tư.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
            <Clock3 className="h-3.5 w-3.5" />
            Đồng bộ gần nhất {data?.updatedAt || "—"}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Hoạt động quản trị gần đây</caption>
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold sm:px-6">Thời gian</th>
                <th className="px-5 py-3 font-semibold sm:px-6">Hoạt động</th>
                <th className="px-5 py-3 font-semibold sm:px-6">
                  Người thực hiện
                </th>
                <th className="px-5 py-3 font-semibold sm:px-6">Đối tượng</th>
                <th className="px-5 py-3 font-semibold sm:px-6">Kết quả</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {eventRows.map((event) => (
                <tr
                  key={event.eventId}
                  className="text-slate-700 hover:bg-slate-50/70"
                >
                  <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500 sm:px-6">
                    {formatEventDate(event.occurredAt)}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 font-medium sm:px-6">
                    {event.action}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500 sm:px-6">
                    {event.actor}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500 sm:px-6">
                    {event.target}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 sm:px-6">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {event.result}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
        Báo cáo được tổng hợp từ dữ liệu vận hành và có thể cập nhật trễ trong
        thời gian ngắn.
      </p>
    </div>
  );
};
