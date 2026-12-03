import { useCallback, useEffect, useMemo, useState } from "react";
import { Gavel, RefreshCw, Search, XCircle } from "lucide-react";
import { adminCancelAuction, listAuctions } from "../api/auctionApi";
import { fetchProductDetail } from "../api/catalogApi";
import type { CatalogProductDetail } from "../types/catalogType";
import { Button } from "../components/ui/button";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useToast } from "../components/ToastProvider";
import { AuctionStatusBadge } from "../components/seller/AuctionStatusBadge";
import type { Auction, AuctionStatus } from "../types/auctionType";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";

const statuses: Array<{ value: "ALL" | AuctionStatus; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "DRAFT", label: "Bản nháp" },
  { value: "SCHEDULED", label: "Đã lên lịch" },
  { value: "ACTIVE", label: "Đang diễn ra" },
  { value: "ENDED", label: "Đã kết thúc" },
  { value: "CANCELLED", label: "Đã hủy" },
  { value: "SETTLED", label: "Đã quyết toán" },
];

function dateText(value: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function money(value: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(value)} VNĐ`;
}

function errorText(error: unknown): string {
  const apiError = error as { status?: number; message?: string };
  if (apiError.status === 401) return "Phiên đăng nhập đã hết hạn.";
  if (apiError.status === 403)
    return "Tài khoản không có quyền hủy phiên đấu giá.";
  if (apiError.status === 404) return "Không tìm thấy phiên đấu giá.";
  if (apiError.status === 409) {
    return "Phiên đấu giá không thể hủy ở trạng thái hiện tại.";
  }
  return getFriendlyErrorMessage(
    error,
    "Không thể thực hiện thao tác. Vui lòng thử lại.",
  );
}

export function AdminAuctionsView() {
  const { success, error: showError } = useToast();
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [products, setProducts] = useState<
    Record<string, CatalogProductDetail>
  >({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"ALL" | AuctionStatus>("ALL");
  const [cancelTarget, setCancelTarget] = useState<Auction | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    listAuctions({
      limit: 100,
      ...(status !== "ALL" ? { status } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
    })
      .then((result) => {
        setAuctions(result.data);
        return Promise.all(
          [...new Set(result.data.map((item) => item.productId))].map(
            (productId) =>
              fetchProductDetail(productId)
                .then((product) => ({ productId, product }))
                .catch(() => null),
          ),
        );
      })
      .then((productResults) => {
        if (!productResults) return;
        setProducts((current) => {
          const next = { ...current };
          for (const result of productResults) {
            if (result) next[result.productId] = result.product;
          }
          return next;
        });
      })
      .catch((reason) => showError(errorText(reason)))
      .finally(() => setLoading(false));
  }, [search, showError, status]);

  useEffect(() => {
    load();
  }, [load]);

  const cancellable = useMemo(
    () =>
      auctions.filter((item) =>
        ["DRAFT", "SCHEDULED", "ACTIVE"].includes(item.status),
      ).length,
    [auctions],
  );

  const refresh = () => {
    setRefreshing(true);
    load();
    window.setTimeout(() => setRefreshing(false), 350);
  };

  const confirmCancel = () => {
    if (!cancelTarget) return;
    setBusy(true);
    adminCancelAuction(cancelTarget.id)
      .then((updated) => {
        setAuctions((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
        setCancelTarget(null);
        success("Đã hủy phiên đấu giá.");
      })
      .catch((reason) => showError(errorText(reason)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">
            <Gavel className="h-4 w-4" />
            Kiểm soát phiên đấu giá
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Quản lý đấu giá
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi toàn bộ phiên đấu giá và xử lý các trường hợp cần can
            thiệp.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={refresh}
          disabled={refreshing}
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} />
          Làm mới
        </Button>
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Tổng số phiên</p>
          <p className="mt-2 text-3xl font-bold text-slate-950">
            {auctions.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">
            Có thể can thiệp
          </p>
          <p className="mt-2 text-3xl font-bold text-indigo-600">
            {cancellable}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Đã hủy</p>
          <p className="mt-2 text-3xl font-bold text-rose-600">
            {auctions.filter((item) => item.status === "CANCELLED").length}
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Tìm kiếm phiên đấu giá</span>
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tìm theo mã sản phẩm hoặc SKU"
            className="h-10 w-full rounded-md border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as typeof status)}
          className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-500"
        >
          {statuses.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Danh sách phiên đấu giá</caption>
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Mã phiên</th>
                <th className="px-5 py-3 font-semibold">Sản phẩm / SKU</th>
                <th className="px-5 py-3 font-semibold">Thời gian</th>
                <th className="px-5 py-3 font-semibold">Giá hiện tại</th>
                <th className="px-5 py-3 font-semibold">Trạng thái</th>
                <th className="px-5 py-3 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-12 text-center text-sm text-slate-500"
                  >
                    Đang tải danh sách phiên đấu giá...
                  </td>
                </tr>
              ) : auctions.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-12 text-center text-sm text-slate-500"
                  >
                    Không có phiên đấu giá phù hợp.
                  </td>
                </tr>
              ) : (
                auctions.map((auction) => {
                  const canCancel = ["DRAFT", "SCHEDULED", "ACTIVE"].includes(
                    auction.status,
                  );
                  return (
                    <tr
                      key={auction.id}
                      className="text-slate-700 hover:bg-slate-50/70"
                    >
                      <td className="whitespace-nowrap px-5 py-4 font-mono text-xs">
                        {auction.auctionCode || "Mã phiên đang cập nhật"}
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-900">
                          {products[auction.productId]?.name ||
                            "Sản phẩm đang cập nhật"}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          SKU{" "}
                          {products[auction.productId]?.skus?.find(
                            (sku) => sku.id === auction.skuId,
                          )?.sku_code || "Đang cập nhật"}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">
                        <div>{dateText(auction.startAt)}</div>
                        <div className="mt-1">→ {dateText(auction.endAt)}</div>
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 font-medium">
                        {money(auction.currentHighestBid)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-4">
                        <AuctionStatusBadge status={auction.status} />
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-right">
                        {canCancel ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setCancelTarget(auction)}
                          >
                            <XCircle />
                            Hủy phiên
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">
                            Không khả dụng
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Hủy phiên đấu giá?"
        description="Phiên bị hủy sẽ không tiếp tục nhận lượt trả giá hoặc quyết toán."
        confirmLabel="Hủy phiên"
        busy={busy}
        onConfirm={confirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
