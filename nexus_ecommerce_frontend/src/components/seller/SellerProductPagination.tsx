import { formatNumber } from "../../lib/format";

type SellerProductPaginationProps = {
  page: number;
  totalPages: number;
  total: number;
  limit: number;
  onPageChange: (page: number) => void;
};

export function SellerProductPagination({
  page,
  totalPages,
  total,
  limit,
  onPageChange,
}: SellerProductPaginationProps) {
  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);

  return (
    <div className="mt-4 flex min-w-0 flex-col items-stretch justify-between gap-3 text-xs text-slate-500 sm:flex-row sm:items-center">
      <div>
        Hiển thị{" "}
        <strong className="font-semibold tabular-nums text-slate-800">
          {formatNumber(start)}
        </strong>{" "}
        -{" "}
        <strong className="font-semibold tabular-nums text-slate-800">
          {formatNumber(end)}
        </strong>{" "}
        trong tổng số{" "}
        <strong className="font-semibold tabular-nums text-slate-800">
          {formatNumber(total)}
        </strong>{" "}
        sản phẩm
      </div>
      <div className="flex w-full items-center justify-between gap-1 sm:w-auto">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span className="sm:hidden">Trước</span>
          <span className="hidden sm:inline">Trang trước</span>
        </button>
        <div className="px-3 py-1.5 font-medium text-slate-800 tabular-nums">
          {page} / {Math.max(totalPages, 1)}
        </div>
        <button
          type="button"
          disabled={page >= totalPages || totalPages === 0}
          onClick={() => onPageChange(page + 1)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span className="sm:hidden">Sau</span>
          <span className="hidden sm:inline">Trang sau</span>
        </button>
      </div>
    </div>
  );
}
