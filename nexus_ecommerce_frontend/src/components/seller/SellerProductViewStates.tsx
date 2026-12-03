import { Archive, RefreshCw } from "lucide-react";
import { Button } from "../ui/button";

type SellerProductViewStatesProps = {
  loading: boolean;
  error: string | null;
  hasItems: boolean;
  onRefresh: () => void;
  onCreate: () => void;
};

export function SellerProductViewStates({
  loading,
  error,
  hasItems,
  onRefresh,
  onCreate,
}: SellerProductViewStatesProps) {
  if (error) {
    return (
      <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-xs text-rose-800 shadow-sm">
        <div>
          <p className="font-bold">Lỗi tải dữ liệu sản phẩm</p>
          <p className="mt-1 text-rose-600">{error}</p>
        </div>
        <Button
          variant="outline"
          className="shrink-0 border-rose-200 bg-white text-xs text-rose-700 hover:bg-rose-100"
          onClick={onRefresh}
        >
          Thử lại
        </Button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
          <RefreshCw className="h-5 w-5 animate-spin text-emerald-600" />
          <span>Đang tải danh sách sản phẩm...</span>
        </div>
      </div>
    );
  }

  if (!hasItems) {
    return (
      <div className="my-4 rounded-2xl border border-slate-200/80 bg-white p-12 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <Archive className="h-8 w-8 stroke-[1.5]" />
        </div>
        <h2 className="text-base font-bold text-slate-800">
          Danh sách sản phẩm trống
        </h2>
        <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
          Cửa hàng của bạn chưa có sản phẩm nào. Hãy bắt đầu bằng cách thêm sản
          phẩm đầu tiên.
        </p>
        <Button
          className="mt-5 bg-emerald-600 text-xs hover:bg-emerald-700"
          onClick={onCreate}
        >
          Thêm sản phẩm mới
        </Button>
      </div>
    );
  }

  return null;
}
