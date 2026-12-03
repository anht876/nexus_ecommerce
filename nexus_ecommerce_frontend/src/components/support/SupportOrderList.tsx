import { useState } from "react";
import { Eye, Search } from "lucide-react";
import { useSupportBuyerNames } from "../../hooks/useSupportBuyerNames";
import type {
  AdminOrderStatus,
  AdminPaymentStatus,
} from "../../types/adminOrderType";
import type { SupportOrdersState } from "../../hooks/useSupportOrders";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SupportCard } from "./SupportShell";
import { SupportPagination } from "./SupportPagination";
import { SupportStateBlock } from "./SupportStateBlock";

type Props = { state: SupportOrdersState; canViewDetail: boolean };
const statuses: AdminOrderStatus[] = [
  "PENDING_PAYMENT",
  "CANCELLATION_PENDING",
  "PAID",
  "PROCESSING",
  "SHIPPED",
  "COMPLETED",
  "CANCELLED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
];
const payments: AdminPaymentStatus[] = [
  "UNPAID",
  "PENDING",
  "PAID",
  "FAILED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
];
const labels: Record<AdminOrderStatus, string> = {
  PENDING_PAYMENT: "Chờ thanh toán",
  CANCELLATION_PENDING: "Đang hủy",
  PAID: "Đã thanh toán",
  PROCESSING: "Đang xử lý",
  SHIPPED: "Đang giao",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  PARTIALLY_REFUNDED: "Hoàn tiền một phần",
  REFUNDED: "Đã hoàn tiền",
};
const money = (amount: string | number) =>
  `${new Intl.NumberFormat("vi-VN").format(Number(amount))} ₫`;

export function SupportOrderList({ state, canViewDetail }: Props) {
  const [search, setSearch] = useState(state.filters.search);
  const buyerNames = useSupportBuyerNames(
    state.data?.items.map((order) => order.buyerUserId) ?? [],
  );
  return (
    <>
      <SupportCard>
        <div className="grid gap-3 md:grid-cols-[1fr_12rem_12rem_auto]">
          <Input
            aria-label="Tìm mã đơn hàng"
            placeholder="Tìm mã đơn hàng"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) =>
              event.key === "Enter" && state.updateFilters({ search })
            }
          />
          <select
            aria-label="Lọc trạng thái đơn hàng"
            className="h-10 rounded-md border border-border bg-white px-3 text-sm"
            value={state.filters.status}
            onChange={(event) =>
              state.updateFilters({
                status: event.target.value as typeof state.filters.status,
              })
            }
          >
            <option value="ALL">Mọi trạng thái đơn</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {labels[status]}
              </option>
            ))}
          </select>
          <select
            aria-label="Lọc trạng thái thanh toán"
            className="h-10 rounded-md border border-border bg-white px-3 text-sm"
            value={state.filters.paymentStatus}
            onChange={(event) =>
              state.updateFilters({
                paymentStatus: event.target
                  .value as typeof state.filters.paymentStatus,
              })
            }
          >
            <option value="ALL">Mọi trạng thái thanh toán</option>
            {payments.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
          <Button
            variant="outline"
            onClick={() => state.updateFilters({ search })}
          >
            <Search /> Tìm
          </Button>
        </div>
      </SupportCard>
      <SupportCard>
        {state.loading && <SupportStateBlock state="loading" />}
        {!state.loading && state.error && (
          <SupportStateBlock
            state="error"
            description={state.error.message}
            onRetry={state.refresh}
          />
        )}
        {!state.loading && !state.error && !state.data?.items.length && (
          <SupportStateBlock
            state="empty"
            title="Không tìm thấy đơn hàng"
            description="Thử thay đổi từ khóa hoặc bộ lọc."
          />
        )}
        {!state.loading && Boolean(state.data?.items.length) && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="p-3">Mã đơn</th>
                  <th className="p-3">Người mua</th>
                  <th className="p-3">Số món</th>
                  <th className="p-3">Tổng tiền</th>
                  <th className="p-3">Trạng thái</th>
                  <th className="p-3">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {state.data?.items.map((order) => (
                  <tr
                    key={order.id}
                    className="border-b border-border last:border-0"
                  >
                    <td className="p-3 font-mono">{order.orderNumber}</td>
                    <td className="p-3">
                      {buyerNames[order.buyerUserId] ?? "Đang tải tên..."}
                    </td>
                    <td className="p-3">{order.itemCount}</td>
                    <td className="p-3">{money(order.totalAmount)}</td>
                    <td className="p-3">{labels[order.status]}</td>
                    <td className="p-3">
                      {canViewDetail && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => state.selectOrder(order.id)}
                        >
                          <Eye /> Chi tiết
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {state.data && (
          <SupportPagination
            page={state.data.meta.page}
            totalPages={state.data.meta.totalPages}
            total={state.data.meta.total}
            limit={state.data.meta.limit}
            onPageChange={(page) => state.updateFilters({ page })}
          />
        )}
      </SupportCard>
    </>
  );
}
