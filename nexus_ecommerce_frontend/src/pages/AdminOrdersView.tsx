import { useMemo, useState } from "react";
import { ClipboardList, Eye, RefreshCw, Search } from "lucide-react";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { useToast } from "../components/ToastProvider";
import { useAdminOrders } from "../hooks/useAdminOrders";
import type {
  AdminOrderDetail,
  AdminOrderStatus,
  AdminPaymentStatus,
} from "../types/adminOrderType";

const statusLabels: Record<AdminOrderStatus, string> = {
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

const paymentLabels: Record<AdminPaymentStatus, string> = {
  UNPAID: "Chưa thanh toán",
  PENDING: "Đang chờ",
  PAID: "Đã thanh toán",
  FAILED: "Thất bại",
  PARTIALLY_REFUNDED: "Hoàn tiền một phần",
  REFUNDED: "Đã hoàn tiền",
};

const money = (value: string | number) =>
  `${new Intl.NumberFormat("vi-VN").format(Number(value))} đ`;
const date = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

function statusColor(status: AdminOrderStatus): string {
  if (status === "PAID" || status === "COMPLETED")
    return "bg-emerald-50 text-emerald-700";
  if (status === "CANCELLED" || status === "REFUNDED")
    return "bg-rose-50 text-rose-700";
  if (status === "PROCESSING" || status === "SHIPPED")
    return "bg-indigo-50 text-indigo-700";
  return "bg-amber-50 text-amber-700";
}

export function AdminOrdersView() {
  const { error: showError } = useToast();
  const state = useAdminOrders();
  const [searchDraft, setSearchDraft] = useState("");
  const selected = state.selected;
  const counts = useMemo(() => {
    const items = state.data?.items || [];
    return {
      total: state.data?.meta.total || 0,
      paid: items.filter((item) => item.paymentStatus === "PAID").length,
      processing: items.filter((item) => item.status === "PROCESSING").length,
      refunded: items.filter((item) => item.status === "REFUNDED").length,
    };
  }, [state.data]);

  const applySearch = () => state.updateFilters({ search: searchDraft });

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">
            <ClipboardList className="h-4 w-4" />
            Commerce operations
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Quản lý đơn hàng
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi và xử lý toàn bộ đơn hàng trên sàn.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={state.refresh}>
          <RefreshCw />
          Làm mới
        </Button>
      </header>

      <section className="grid gap-4 sm:grid-cols-4">
        {[
          ["Tổng đơn", counts.total, "text-slate-950"],
          ["Đã thanh toán", counts.paid, "text-emerald-600"],
          ["Đang xử lý", counts.processing, "text-indigo-600"],
          ["Đã hoàn tiền", counts.refunded, "text-rose-600"],
        ].map(([label, value, color]) => (
          <div
            key={String(label)}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <p className="text-xs font-semibold text-slate-500">{label}</p>
            <p className={`mt-2 text-3xl font-bold ${color}`}>{value}</p>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Tìm đơn hàng</span>
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && applySearch()}
            placeholder="Tìm mã đơn hàng"
            className="h-10 w-full rounded-md border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <select
          value={state.filters.status}
          onChange={(event) =>
            state.updateFilters({
              status: event.target.value as typeof state.filters.status,
            })
          }
          className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-500"
        >
          <option value="ALL">Tất cả trạng thái</option>
          {Object.entries(statusLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={state.filters.paymentStatus}
          onChange={(event) =>
            state.updateFilters({
              paymentStatus: event.target
                .value as typeof state.filters.paymentStatus,
            })
          }
          className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-500"
        >
          <option value="ALL">Tất cả thanh toán</option>
          {Object.entries(paymentLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={state.filters.dateRange}
          onChange={(event) =>
            state.updateFilters({
              dateRange: event.target.value as typeof state.filters.dateRange,
            })
          }
          className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-500"
        >
          <option value="ALL">Mọi thời gian</option>
          <option value="7D">7 ngày qua</option>
          <option value="30D">30 ngày qua</option>
        </select>
        <Button variant="outline" size="sm" onClick={applySearch}>
          Tìm kiếm
        </Button>
      </section>

      {Boolean(state.error) && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          Không tải được đơn hàng. Kiểm tra quyền `ORDER.VIEW` hoặc kết nối
          Commerce Service.
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Danh sách đơn hàng</caption>
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Mã đơn</th>
                <th className="px-5 py-3 font-semibold">Người mua</th>
                <th className="px-5 py-3 font-semibold">Số sản phẩm</th>
                <th className="px-5 py-3 font-semibold">Tổng tiền</th>
                <th className="px-5 py-3 font-semibold">Trạng thái</th>
                <th className="px-5 py-3 font-semibold">Thời gian</th>
                <th className="px-5 py-3 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.loading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-12 text-center text-sm text-slate-500"
                  >
                    Đang tải dữ liệu...
                  </td>
                </tr>
              ) : state.data?.items.length ? (
                state.data.items.map((order) => (
                  <tr
                    key={order.id}
                    className="text-slate-700 hover:bg-slate-50/70"
                  >
                    <td className="whitespace-nowrap px-5 py-4 font-mono text-xs font-semibold text-slate-900">
                      {order.orderNumber}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      {order.buyerName?.trim() || "Không rõ"}
                    </td>
                    <td className="px-5 py-4">{order.itemCount}</td>
                    <td className="whitespace-nowrap px-5 py-4 font-medium">
                      {money(order.totalAmount)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusColor(order.status)}`}
                      >
                        {statusLabels[order.status]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">
                      {date(order.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => state.selectOrder(order.id)}
                      >
                        <Eye /> Chi tiết
                      </Button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-12 text-center text-sm text-slate-500"
                  >
                    Không có đơn hàng phù hợp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {state.data && state.data.meta.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            <span>
              Trang {state.data.meta.page} / {state.data.meta.totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={state.filters.page <= 1}
                onClick={() =>
                  state.updateFilters({ page: state.filters.page - 1 })
                }
              >
                Trước
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={state.filters.page >= state.data.meta.totalPages}
                onClick={() =>
                  state.updateFilters({ page: state.filters.page + 1 })
                }
              >
                Sau
              </Button>
            </div>
          </div>
        )}
      </section>

      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => !open && state.setSelected(null)}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto bg-white text-slate-900">
          {state.detailLoading ? (
            <p className="py-10 text-center">Đang tải chi tiết...</p>
          ) : (
            selected && (
              <AdminOrderDetail
                order={selected}
                onError={(message) => showError(message)}
              />
            )
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AdminOrderDetail({
  order,
  onError,
}: {
  order: AdminOrderDetail;
  onError: (message: string) => void;
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>{order.orderNumber}</DialogTitle>
        <DialogDescription>
          Người mua: {order.buyerName?.trim() || "Không rõ"}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-5">
        <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
          <div>
            <p className="text-xs text-slate-500">Trạng thái</p>
            <p className="mt-1 font-semibold">{statusLabels[order.status]}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Thanh toán</p>
            <p className="mt-1 font-semibold">
              {paymentLabels[order.paymentStatus]}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Tổng tiền</p>
            <p className="mt-1 font-semibold">{money(order.totalAmount)}</p>
          </div>
        </div>
        <section>
          <h3 className="mb-2 font-semibold">Sản phẩm</h3>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full text-left text-sm">
              <tbody className="divide-y divide-slate-100">
                {order.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-3">
                      <p className="font-medium">
                        {String(
                          item.productSnapshot.name ||
                            item.productSnapshot.productName ||
                            item.skuId,
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        SKU {item.skuId} · x{item.quantity}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-right font-medium">
                      {money(item.lineTotalAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section>
          <h3 className="mb-2 font-semibold">Lịch sử trạng thái</h3>
          <div className="space-y-2">
            {order.statusHistory.map((entry, index) => (
              <div
                key={`${entry.createdAt}-${index}`}
                className="rounded-lg border border-slate-200 p-3"
              >
                <div className="flex justify-between gap-3">
                  <span className="font-medium">
                    {statusLabels[entry.newStatus]}
                  </span>
                  <time className="text-xs text-slate-500">
                    {date(entry.createdAt)}
                  </time>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {entry.reasonCode || "Cập nhật hệ thống"}
                </p>
              </div>
            ))}
          </div>
        </section>
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
          Tính năng hủy và hoàn tiền hiện chưa khả dụng.
        </p>
      </div>
    </>
  );
}
