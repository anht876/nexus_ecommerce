import type {
  OrderFilterState,
  OrderStatusFilter,
} from "../../types/orderType";

interface OrderHistorySummaryProps {
  counts: Record<OrderStatusFilter, number>;
  activeStatus: OrderStatusFilter;
  isLoading: boolean;
  hasError: boolean;
  onChange: (next: Partial<OrderFilterState>) => void;
}

const SUMMARY_ITEMS: Array<{
  label: string;
  countKey: keyof Record<OrderStatusFilter, number>;
  filterValue: OrderStatusFilter;
}> = [
  { label: "Tổng số đơn", countKey: "ALL", filterValue: "ALL" },
  { label: "Đang xử lý", countKey: "PROCESSING", filterValue: "PROCESSING" },
  { label: "Đang giao", countKey: "SHIPPING", filterValue: "SHIPPING" },
  { label: "Đã giao", countKey: "DELIVERED", filterValue: "DELIVERED" },
];

export function OrderHistorySummary({
  counts,
  activeStatus,
  isLoading,
  hasError,
  onChange,
}: OrderHistorySummaryProps) {
  if (hasError) return null;

  return (
    <div className="grid grid-cols-2 divide-x divide-border rounded-lg border border-border bg-surface sm:grid-cols-4">
      {SUMMARY_ITEMS.map((item) => {
        const active = activeStatus === item.filterValue;
        return (
          <button
            key={item.label}
            type="button"
            onClick={() => onChange({ status: item.filterValue })}
            className={`px-4 py-2.5 text-left transition-colors first:rounded-l-lg last:rounded-r-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
              active ? "bg-primary-soft/60" : "hover:bg-bg"
            }`}
          >
            <p className="text-xs text-text-muted">{item.label}</p>
            <p
              className={`mt-0.5 tabular-nums text-lg font-bold ${
                active ? "text-primary" : "text-text"
              }`}
            >
              {isLoading ? "—" : counts[item.countKey]}
            </p>
          </button>
        );
      })}
    </div>
  );
}
