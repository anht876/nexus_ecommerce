import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import type { BuyerOrderSummary, OrderFilterState } from "../types/orderType";
import { OrderFilterBar } from "../components/orders/OrderFilterBar";
import { OrderHistoryCard } from "../components/orders/OrderHistoryCard";
import { OrderHistorySkeleton } from "../components/orders/OrderHistorySkeleton";
import { filterOrdersBySearch } from "../utils/orderFilters";
import { SupportPagination } from "../components/support/SupportPagination";
import { OrderHistoryState } from "../components/orders/OrderHistoryState";

interface BuyerOrderHistoryViewProps {
  orders: BuyerOrderSummary[];
  page: number;
  meta: { page: number; limit: number; total: number; totalPages: number };
  isLoading: boolean;
  errorMessage: string | null;
  filters: OrderFilterState;
  onFiltersChange: (next: Partial<OrderFilterState>) => void;
  onPageChange: (page: number) => void;
  onResetFilters: () => void;
  onRetry: () => void;
  onOpenDetail: (orderId: string) => void;
  onPayNow: (order: BuyerOrderSummary) => void;
  onRateOrder: (order: BuyerOrderSummary) => void;
  onReorder: (order: BuyerOrderSummary) => void;
  onNavigateHome: () => void;
}

export function BuyerOrderHistoryView({
  orders,
  page,
  meta,
  isLoading,
  errorMessage,
  filters,
  onFiltersChange,
  onPageChange,
  onResetFilters,
  onRetry,
  onOpenDetail,
  onPayNow,
  onRateOrder,
  onReorder,
  onNavigateHome,
}: BuyerOrderHistoryViewProps) {
  const filteredOrders = useMemo(
    () => filterOrdersBySearch(orders, filters.searchQuery),
    [orders, filters.searchQuery],
  );

  return (
    <div className="mx-auto max-w-6xl overflow-hidden px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <nav
        aria-label="Điều hướng phân cấp"
        className="mb-4 flex items-center gap-1.5 text-xs text-text-muted"
      >
        <button
          type="button"
          onClick={onNavigateHome}
          className="rounded transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Trang chủ
        </button>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="font-medium text-text">Đơn hàng</span>
      </nav>

      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
          Đơn hàng
        </h1>
        <p className="mt-1.5 max-w-full truncate text-sm text-text-secondary sm:max-w-none">
          Theo dõi các đơn hàng bạn đã đặt và xem chi tiết giao dịch.
        </p>
      </div>

      <div className="mb-6">
        <OrderFilterBar
          filters={filters}
          onChange={onFiltersChange}
          onReset={onResetFilters}
        />
      </div>

      {isLoading ? (
        <OrderHistorySkeleton />
      ) : errorMessage ? (
        <OrderHistoryState kind="error" onRetry={onRetry} />
      ) : orders.length === 0 &&
        (filters.status !== "ALL" || filters.timeRange !== "ALL") ? (
        <OrderHistoryState kind="filtered" onResetFilters={onResetFilters} />
      ) : orders.length === 0 ? (
        <OrderHistoryState kind="empty" onNavigateHome={onNavigateHome} />
      ) : filteredOrders.length === 0 ? (
        <OrderHistoryState kind="filtered" onResetFilters={onResetFilters} />
      ) : (
        <div className="space-y-4">
          <p className="text-xs font-medium text-text-muted">
            Hiển thị {filteredOrders.length} đơn trong {orders.length} đơn của
            trang này
          </p>
          {filteredOrders.map((order) => (
            <OrderHistoryCard
              key={order.id}
              order={order}
              onOpenDetail={onOpenDetail}
              onPayNow={onPayNow}
              onRateOrder={onRateOrder}
              onReorder={onReorder}
            />
          ))}
        </div>
      )}
      {!isLoading && !errorMessage && meta.totalPages > 1 && (
        <div className="mt-6 overflow-hidden rounded-lg border border-border">
          <SupportPagination
            page={page}
            totalPages={meta.totalPages}
            total={meta.total}
            limit={meta.limit}
            onPageChange={onPageChange}
          />
        </div>
      )}
    </div>
  );
}
