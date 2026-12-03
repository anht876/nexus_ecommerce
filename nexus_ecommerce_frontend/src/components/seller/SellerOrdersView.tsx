import { RefreshCw, Search } from "lucide-react";
import { useState } from "react";
import { useSellerOrders } from "../../hooks/useSellerOrders";
import type {
  SellerOrderQuery,
  SellerOrderStatus,
  SellerPaymentStatus,
} from "../../types/sellerOrderType";
import {
  formatSellerDate,
  formatSellerMoney,
} from "../../utils/sellerCenterFormat";
import { SellerPageState } from "./SellerPageState";
import { SellerOrderDetailDrawer } from "./SellerOrderDetailDrawer";

const orderStatuses: Array<{ value: SellerOrderStatus; label: string }> = [
  { value: "PENDING_PAYMENT", label: "Chờ thanh toán" },
  { value: "PAID", label: "Đã thanh toán" },
  { value: "PROCESSING", label: "Đang xử lý" },
  { value: "SHIPPED", label: "Đang giao" },
  { value: "COMPLETED", label: "Hoàn tất" },
  { value: "CANCELLED", label: "Đã hủy" },
  { value: "REFUNDED", label: "Đã hoàn tiền" },
];

const paymentStatuses: Array<{
  value: SellerPaymentStatus;
  label: string;
}> = [
  { value: "UNPAID", label: "Chưa thanh toán" },
  { value: "PENDING", label: "Đang chờ" },
  { value: "PAID", label: "Đã thanh toán" },
  { value: "FAILED", label: "Thất bại" },
  { value: "REFUNDED", label: "Đã hoàn tiền" },
];

const statusLabels = Object.fromEntries(
  orderStatuses.map((item) => [item.value, item.label]),
);

const paymentLabels = Object.fromEntries(
  paymentStatuses.map((item) => [item.value, item.label]),
);

function statusTone(value: string) {
  if (value === "COMPLETED" || value === "PAID") {
    return "bg-emerald-50 text-emerald-700";
  }
  if (value === "CANCELLED" || value === "REFUNDED" || value === "FAILED") {
    return "bg-rose-50 text-rose-700";
  }
  return "bg-amber-50 text-amber-700";
}

export function SellerOrdersView({ userId }: { userId: string }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<SellerOrderStatus | "">("");
  const [paymentStatus, setPaymentStatus] = useState<SellerPaymentStatus | "">(
    "",
  );
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selected, setSelected] = useState<
    Parameters<typeof SellerOrderDetailDrawer>[0]["order"] | null
  >(null);

  const query: SellerOrderQuery = {
    status: status || undefined,
    paymentStatus: paymentStatus || undefined,
    orderNumber: search || undefined,
    startDate: startDate ? `${startDate}T00:00:00.000Z` : undefined,
    endDate: endDate ? `${endDate}T23:59:59.999Z` : undefined,
    page,
    limit: 20,
  };
  const { data, statistics, loading, error, refetch } = useSellerOrders(query);

  const clear = () => {
    setStatus("");
    setPaymentStatus("");
    setSearch("");
    setStartDate("");
    setEndDate("");
    setPage(1);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Seller Center / Quản lý kinh doanh
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950">
            Quản lý đơn hàng
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi đơn hàng và doanh thu từ các mặt hàng thuộc shop.
          </p>
        </div>
        <button
          type="button"
          onClick={refetch}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <RefreshCw size={16} />
          Làm mới
        </button>
      </header>

      <SellerPageState loading={loading} error={error} retry={refetch}>
        {data && statistics && (
          <>
            <section className="grid gap-4 md:grid-cols-2">
              <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-sm text-slate-500">Tổng đơn của shop</p>
                <p className="mt-2 text-3xl font-bold text-slate-950">
                  {statistics.summary.totalOrders.toLocaleString("vi-VN")}
                </p>
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-sm text-slate-500">Doanh thu trọn đời</p>
                <p className="mt-2 text-3xl font-bold text-slate-950">
                  {formatSellerMoney(statistics.summary.lifetimeRevenue, "VND")}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Tính từ đơn đã thanh toán, đang xử lý, đang giao hoặc hoàn tất
                </p>
              </article>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Search className="h-4 w-4 text-emerald-600" />
                Bộ lọc đơn hàng
              </div>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
                <label className="text-xs font-semibold text-slate-600">
                  Trạng thái đơn
                  <select
                    className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal"
                    value={status}
                    onChange={(event) => {
                      setPage(1);
                      setStatus(event.target.value as SellerOrderStatus | "");
                    }}
                  >
                    <option value="">Tất cả</option>
                    {orderStatuses.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Thanh toán
                  <select
                    className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal"
                    value={paymentStatus}
                    onChange={(event) => {
                      setPage(1);
                      setPaymentStatus(
                        event.target.value as SellerPaymentStatus | "",
                      );
                    }}
                  >
                    <option value="">Tất cả</option>
                    {paymentStatuses.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600 lg:col-span-2">
                  Mã đơn
                  <input
                    className="mt-1 block h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                    placeholder="Tìm mã đơn"
                    value={search}
                    onChange={(event) => {
                      setPage(1);
                      setSearch(event.target.value);
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={clear}
                  className="self-end rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Xóa bộ lọc
                </button>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="text-xs font-semibold text-slate-600">
                  Từ ngày
                  <input
                    type="date"
                    className="mt-1 block h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"
                    value={startDate}
                    onChange={(event) => {
                      setPage(1);
                      setStartDate(event.target.value);
                    }}
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Đến ngày
                  <input
                    type="date"
                    className="mt-1 block h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"
                    value={endDate}
                    onChange={(event) => {
                      setPage(1);
                      setEndDate(event.target.value);
                    }}
                  />
                </label>
              </div>
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Mã đơn</th>
                      <th className="px-5 py-3 font-semibold">Ngày tạo</th>
                      <th className="px-5 py-3 font-semibold">Người nhận</th>
                      <th className="px-5 py-3 font-semibold">Sản phẩm</th>
                      <th className="px-5 py-3 text-right font-semibold">
                        Doanh thu shop
                      </th>
                      <th className="px-5 py-3 font-semibold">Thanh toán</th>
                      <th className="px-5 py-3 font-semibold">Trạng thái</th>
                      <th className="px-5 py-3 text-right font-semibold">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-4 font-mono text-xs font-semibold text-slate-900">
                          {item.orderNumber}
                        </td>
                        <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">
                          {formatSellerDate(item.placedAt)}
                        </td>
                        <td className="px-5 py-4 text-slate-700">
                          {item.recipientName || "Khách hàng"}
                          <span className="mt-1 block text-xs text-slate-400">
                            {item.city || "Chưa cập nhật"}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-slate-600">
                          {item.sellerItemCount} mặt hàng
                        </td>
                        <td className="px-5 py-4 text-right font-semibold text-slate-900">
                          {formatSellerMoney(item.sellerSubtotalAmount, "VND")}
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone(item.paymentStatus)}`}
                          >
                            {paymentLabels[item.paymentStatus] ??
                              item.paymentStatus}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone(item.status)}`}
                          >
                            {statusLabels[item.status] ?? item.status}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => setSelected(item)}
                            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Xem chi tiết
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.items.length === 0 && (
                  <p className="p-10 text-center text-sm text-slate-500">
                    Không có đơn hàng phù hợp với bộ lọc.
                  </p>
                )}
              </div>
            </section>

            <div className="flex items-center justify-end gap-3 text-sm font-medium text-slate-600">
              <span>
                Trang {data.meta.page} / {data.meta.totalPages} ·{" "}
                {data.meta.total} đơn
              </span>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-40"
              >
                Trước
              </button>
              <button
                type="button"
                disabled={page >= data.meta.totalPages}
                onClick={() => setPage((value) => value + 1)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-40"
              >
                Sau
              </button>
            </div>
          </>
        )}
      </SellerPageState>
      {selected && (
        <SellerOrderDetailDrawer
          order={selected}
          userId={userId}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
