import { Plus, RefreshCw } from "lucide-react";
import { Button } from "../ui/button";

type SellerProductViewHeaderProps = {
  loading: boolean;
  onRefresh: () => void;
  onCreate: () => void;
};

export function SellerProductViewHeader({
  loading,
  onRefresh,
  onCreate,
}: SellerProductViewHeaderProps) {
  return (
    <div className="mb-5 flex min-w-0 flex-col justify-between gap-4 sm:mb-6 sm:flex-row sm:items-center">
      <div className="min-w-0">
        <div className="mb-1 flex min-w-0 items-center gap-2 overflow-hidden text-xs text-slate-500">
          <span>Seller Center</span>
          <span>/</span>
          <span className="font-medium text-slate-900">Quản lý sản phẩm</span>
        </div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          Quản lý sản phẩm
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Quản lý danh mục sản phẩm, hình ảnh và phân loại biến thể SKU.
        </p>
      </div>
      <div className="flex w-full gap-2 sm:w-auto">
        <Button
          variant="outline"
          className="min-w-0 flex-1 border-slate-200 bg-white text-xs shadow-sm sm:flex-none"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw className={loading ? "animate-spin" : undefined} />
          Làm mới
        </Button>
        <Button
          className="min-w-0 flex-1 bg-emerald-600 text-xs shadow-sm hover:bg-emerald-700 sm:flex-none"
          onClick={onCreate}
        >
          <Plus />
          Thêm sản phẩm
        </Button>
      </div>
    </div>
  );
}
