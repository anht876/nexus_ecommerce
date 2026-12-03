import { Package, RefreshCw, Search, Warehouse } from "lucide-react";
import { useState } from "react";
import { useSellerInventory } from "../../hooks/useSellerInventory";
import type { SellerInventoryQuery } from "../../types/sellerInventoryType";
import { SellerPageState } from "./SellerPageState";
import { SellerIntakeRequests } from "./SellerIntakeRequests";

const pageSize = 20;

function quantity(value: string): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString("vi-VN") : "—";
}

export function SellerInventoryView() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState<SellerInventoryQuery>({
    page: 1,
    limit: pageSize,
  });
  const { data, loading, error, refetch } = useSellerInventory(query);

  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery((current) => ({
      ...current,
      search: search.trim() || undefined,
      page: 1,
    }));
  }

  function clearSearch() {
    setSearch("");
    setQuery((current) => ({ ...current, search: undefined, page: 1 }));
  }

  const rows = data?.items ?? [];
  const totalPages = data?.pagination.totalPages ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Seller Center / Vận hành
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950">Tồn kho</h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi lượng hàng tại từng kho. Dữ liệu được cập nhật từ hoạt động
            nhập và xuất kho.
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
        <SellerIntakeRequests onReceived={refetch} />
        <section className="grid gap-4 sm:grid-cols-3">
          <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Package className="h-4 w-4 text-emerald-600" />
              Mặt hàng đang theo dõi
            </div>
            <p className="mt-3 text-3xl font-bold text-slate-950">
              {data?.pagination.total ?? 0}
            </p>
          </article>
          <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Warehouse className="h-4 w-4 text-sky-600" />
              Tồn khả dụng trên trang
            </div>
            <p className="mt-3 text-3xl font-bold text-slate-950">
              {quantity(
                rows
                  .reduce((sum, item) => sum + Number(item.availableQty), 0)
                  .toString(),
              )}
            </p>
          </article>
          <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-sm text-slate-500">Đang giữ trên trang</p>
            <p className="mt-3 text-3xl font-bold text-amber-600">
              {quantity(
                rows
                  .reduce((sum, item) => sum + Number(item.reservedQty), 0)
                  .toString(),
              )}
            </p>
          </article>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <form
            onSubmit={submitSearch}
            className="flex flex-col gap-3 md:flex-row md:items-center"
          >
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm theo sản phẩm, SKU hoặc kho"
                className="w-full rounded-lg border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Tìm kiếm
            </button>
            {query.search && (
              <button
                type="button"
                onClick={clearSearch}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                Xóa lọc
              </button>
            )}
          </form>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Sản phẩm / SKU</th>
                  <th className="px-5 py-3 font-semibold">Kho</th>
                  <th className="px-5 py-3 text-right font-semibold">
                    Tổng tồn
                  </th>
                  <th className="px-5 py-3 text-right font-semibold">
                    Khả dụng
                  </th>
                  <th className="px-5 py-3 text-right font-semibold">
                    Đang giữ
                  </th>
                  <th className="px-5 py-3 text-right font-semibold">
                    Không khả dụng
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((item) => {
                  const lowStock = Number(item.availableQty) <= 7;
                  return (
                    <tr
                      key={`${item.skuId}-${item.warehouseId}`}
                      className="hover:bg-slate-50/70"
                    >
                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-900">
                          {item.productName}
                        </p>
                        <p className="mt-1 font-mono text-xs text-slate-500">
                          {item.skuCode}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-700">
                          {item.warehouseCode}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {item.warehouseName || "Kho chưa đặt tên"}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-right font-semibold text-slate-900">
                        {quantity(item.totalQty)}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <span
                          className={
                            lowStock
                              ? "font-semibold text-rose-600"
                              : "font-semibold text-emerald-700"
                          }
                        >
                          {quantity(item.availableQty)}
                        </span>
                        {lowStock && (
                          <span className="mt-1 block text-xs text-rose-500">
                            Sắp hết
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right text-amber-700">
                        {quantity(item.reservedQty)}
                      </td>
                      <td className="px-5 py-4 text-right text-slate-600">
                        {quantity(item.unavailableQty)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && (
            <div className="p-12 text-center">
              <Package className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 font-semibold text-slate-700">
                {query.search
                  ? "Không tìm thấy mặt hàng phù hợp"
                  : "Chưa có tồn kho"}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                {query.search
                  ? "Thử từ khóa khác để tìm mặt hàng."
                  : "Tồn kho sẽ xuất hiện sau khi hàng được nhập vào kho."}
              </p>
            </div>
          )}
        </section>

        {data && data.pagination.total > 0 && (
          <div className="flex items-center justify-end gap-3 text-sm text-slate-600">
            <span>
              Trang {data.pagination.page} / {Math.max(totalPages, 1)} ·{" "}
              {data.pagination.total} mặt hàng
            </span>
            <button
              type="button"
              disabled={query.page <= 1}
              onClick={() =>
                setQuery((current) => ({ ...current, page: current.page - 1 }))
              }
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              Trước
            </button>
            <button
              type="button"
              disabled={query.page >= totalPages}
              onClick={() =>
                setQuery((current) => ({ ...current, page: current.page + 1 }))
              }
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              Sau
            </button>
          </div>
        )}
      </SellerPageState>
    </div>
  );
}
