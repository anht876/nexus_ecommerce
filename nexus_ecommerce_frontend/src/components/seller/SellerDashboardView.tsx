import { useSellerDashboard } from "../../hooks/useSellerDashboard";
import { formatSellerMoney, errorText } from "../../utils/sellerCenterFormat";

const statusLabels: Record<string, string> = {
  PENDING_PAYMENT: "Chờ thanh toán",
  PAID: "Đã thanh toán",
  PROCESSING: "Đang xử lý",
  SHIPPED: "Đang giao",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  REFUNDED: "Đã hoàn tiền",
};

const emptyDashboard = {
  summary: {
    totalSales: "0",
    totalOrders: 0,
    pendingOrders: 0,
    shippingOrders: 0,
    refundedAmount: "0",
  },
  sales: [],
  topProducts: [],
  recentOrders: [],
  lowStock: [],
};

export function SellerDashboardView() {
  const { data, loading, error } = useSellerDashboard();
  const dashboard = data
    ? {
        summary: data.summary.summary,
        sales: data.sales.timeSeries.map((item) => ({
          label: item.date,
          value: item.salesAmount,
        })),
        topProducts: data.topProducts.topProducts,
        recentOrders: data.recentOrders.recentOrders,
        lowStock: data.lowStock.lowStock,
      }
    : emptyDashboard;
  const sales = dashboard.sales.slice(-7);
  const maxSales = Math.max(1, ...sales.map((item) => Number(item.value)));

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase text-emerald-700">
            Seller Center / Tổng quan
          </p>
          <h1 className="mt-1 text-2xl font-bold">Tổng quan cửa hàng</h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi nhanh doanh thu, đơn hàng và tình hình vận hành cửa hàng.
          </p>
        </div>
      </header>

      {Boolean(error) && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {errorText(error)}
        </p>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          [
            "Tổng doanh số",
            formatSellerMoney(dashboard.summary.totalSales, "VND"),
          ],
          [
            "Tổng đơn hàng",
            dashboard.summary.totalOrders.toLocaleString("vi-VN"),
          ],
          [
            "Cần xử lý",
            dashboard.summary.pendingOrders.toLocaleString("vi-VN"),
          ],
          [
            "Đang giao",
            dashboard.summary.shippingOrders.toLocaleString("vi-VN"),
          ],
          [
            "Đã hoàn tiền",
            formatSellerMoney(dashboard.summary.refundedAmount, "VND"),
          ],
        ].map(([label, value]) => (
          <article
            key={label}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-2 text-2xl font-bold text-slate-950">{value}</p>
          </article>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-slate-900">Doanh thu 7 ngày</h2>
              <p className="mt-1 text-xs text-slate-500">
                Tổng doanh số theo ngày
              </p>
            </div>
          </div>
          <div className="mt-6 flex h-44 items-end gap-2 sm:gap-4">
            {sales.map((item) => (
              <div
                key={item.label}
                className="flex min-w-0 flex-1 flex-col items-center gap-2"
              >
                <div className="flex h-36 w-full items-end">
                  <div
                    className="w-full rounded-t-md bg-emerald-500 transition-all"
                    style={{
                      height: `${Math.max(12, (Number(item.value) / maxSales) * 100)}%`,
                    }}
                    title={formatSellerMoney(item.value, "VND")}
                  />
                </div>
                <span className="text-[11px] text-slate-500">{item.label}</span>
              </div>
            ))}
          </div>
        </article>

        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900">Đơn hàng gần đây</h2>
          <div className="mt-4 space-y-3">
            {dashboard.recentOrders.map((order) => (
              <div
                key={order.code}
                className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 last:border-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-semibold text-slate-900">
                    {order.code}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {order.buyer}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold text-slate-900">
                    {formatSellerMoney(order.amount, "VND")}
                  </p>
                  <span className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                    {statusLabels[order.status] ?? order.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </article>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-slate-900">
                Sản phẩm bán chạy
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Theo số lượng đã bán
              </p>
            </div>
            <span className="text-xs text-slate-400">Dữ liệu thật</span>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="text-xs text-slate-500">
                <tr>
                  <th className="pb-3 font-medium">Sản phẩm</th>
                  <th className="pb-3 text-right font-medium">Đã bán</th>
                  <th className="pb-3 text-right font-medium">Doanh thu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dashboard.topProducts.map((product) => (
                  <tr key={product.sku}>
                    <td className="py-3">
                      <p className="font-medium text-slate-900">
                        {product.name}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-slate-400">
                        {product.sku}
                      </p>
                    </td>
                    <td className="py-3 text-right font-semibold">
                      {product.sold}
                    </td>
                    <td className="py-3 text-right font-medium">
                      {formatSellerMoney(product.revenue, "VND")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
        <article className="rounded-xl border border-amber-200 bg-amber-50/60 p-5 shadow-xs">
          <h2 className="font-semibold text-amber-950">Cảnh báo tồn kho</h2>
          <p className="mt-1 text-xs text-amber-800">
            Sản phẩm cần được bổ sung trong kho.
          </p>
          <div className="mt-4 space-y-3">
            {dashboard.lowStock.length > 0 ? (
              dashboard.lowStock.map((product) => (
                <div
                  key={product.sku}
                  className="flex items-center justify-between rounded-lg border border-amber-200 bg-white/70 p-3"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {product.productName}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-slate-500">
                      {product.sku}
                    </p>
                  </div>
                  <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700">
                    Còn {product.stock}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">
                Không có sản phẩm sắp hết hàng.
              </p>
            )}
          </div>
        </article>
      </section>
    </div>
  );
}
