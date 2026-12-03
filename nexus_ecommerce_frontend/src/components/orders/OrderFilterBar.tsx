import { Search, X, Calendar, ArrowUpDown } from "lucide-react";
import type {
  OrderFilterState,
  OrderSortOption,
  OrderStatusFilter,
  OrderTimeRange,
} from "../../types/orderType";

interface OrderFilterBarProps {
  filters: OrderFilterState;
  onChange: (next: Partial<OrderFilterState>) => void;
  onReset: () => void;
}

const STATUS_TABS: Array<{ value: OrderStatusFilter; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "PENDING_PAYMENT", label: "Chờ thanh toán" },
  { value: "PAID", label: "Đã thanh toán" },
  { value: "PROCESSING", label: "Đang xử lý" },
  { value: "SHIPPING", label: "Đang giao" },
  { value: "DELIVERED", label: "Đã giao" },
  { value: "CANCELLED", label: "Đã hủy" },
  { value: "REFUND_GROUP", label: "Hoàn tiền" },
];

const TIME_OPTIONS: Array<{ value: OrderTimeRange; label: string }> = [
  { value: "ALL", label: "Tất cả thời gian" },
  { value: "LAST_30_DAYS", label: "30 ngày qua" },
  { value: "LAST_3_MONTHS", label: "3 tháng qua" },
  { value: "THIS_YEAR", label: "Năm nay" },
];

const SORT_OPTIONS: Array<{ value: OrderSortOption; label: string }> = [
  { value: "NEWEST", label: "Mới nhất" },
  { value: "OLDEST", label: "Cũ nhất" },
  { value: "AMOUNT_DESC", label: "Tổng tiền cao đến thấp" },
  { value: "AMOUNT_ASC", label: "Tổng tiền thấp đến cao" },
];

export function OrderFilterBar({
  filters,
  onChange,
  onReset,
}: OrderFilterBarProps) {
  const hasActiveFilters =
    filters.status !== "ALL" ||
    filters.searchQuery.trim() !== "" ||
    filters.timeRange !== "ALL" ||
    filters.sortBy !== "NEWEST";

  return (
    <section
      aria-label="Bộ lọc đơn hàng"
      className="overflow-hidden rounded-lg border border-border bg-surface"
    >
      {/* Status Tabs */}
      <div
        role="tablist"
        aria-label="Lọc theo trạng thái đơn hàng"
        className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-border px-3 pt-2 sm:px-4"
      >
        {STATUS_TABS.map((tab) => {
          const isActive = filters.status === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange({ status: tab.value })}
              className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
                isActive
                  ? "border-primary text-primary"
                  : "border-transparent text-text-secondary hover:text-text"
              }`}
            >
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Search, Time Range, Sort */}
      <div className="flex flex-col gap-3 p-3 sm:p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
            aria-hidden="true"
          />
          <input
            type="text"
            value={filters.searchQuery}
            onChange={(e) => onChange({ searchQuery: e.target.value })}
            placeholder="Tìm trong trang này theo mã đơn, người bán hoặc sản phẩm..."
            aria-label="Tìm trong trang hiện tại theo mã đơn, người bán hoặc sản phẩm"
            className="h-10 w-full rounded-lg border border-border bg-surface pl-9 pr-9 text-sm text-text placeholder:text-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
          />
          {filters.searchQuery && (
            <button
              type="button"
              onClick={() => onChange({ searchQuery: "" })}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-text-muted transition-colors hover:bg-surface-subtle hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          {/* Time Filter */}
          <div className="relative flex items-center">
            <Calendar
              className="pointer-events-none absolute left-3 h-4 w-4 text-text-muted"
              aria-hidden="true"
            />
            <select
              value={filters.timeRange}
              onChange={(e) =>
                onChange({ timeRange: e.target.value as OrderTimeRange })
              }
              aria-label="Lọc theo thời gian"
              className="h-10 w-full appearance-none rounded-lg border border-border bg-surface pl-9 pr-8 text-sm font-medium text-text transition-colors hover:border-slate-300 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 sm:w-44"
            >
              {TIME_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-2.5 text-text-muted">
              <svg
                className="h-4 w-4"
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                  clipRule="evenodd"
                />
              </svg>
            </span>
          </div>

          {/* Sort Filter */}
          <div className="relative flex items-center">
            <ArrowUpDown
              className="pointer-events-none absolute left-3 h-4 w-4 text-text-muted"
              aria-hidden="true"
            />
            <select
              value={filters.sortBy}
              onChange={(e) =>
                onChange({ sortBy: e.target.value as OrderSortOption })
              }
              aria-label="Sắp xếp đơn hàng"
              className="h-10 w-full appearance-none rounded-lg border border-border bg-surface pl-9 pr-8 text-sm font-medium text-text transition-colors hover:border-slate-300 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 sm:w-52"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-2.5 text-text-muted">
              <svg
                className="h-4 w-4"
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                  clipRule="evenodd"
                />
              </svg>
            </span>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onReset}
              className="h-10 shrink-0 whitespace-nowrap rounded-lg px-3 text-sm font-medium text-primary transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Đặt lại
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
