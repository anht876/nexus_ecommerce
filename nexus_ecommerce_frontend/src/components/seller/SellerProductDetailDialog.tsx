import { ArrowRightLeft, Edit3, Lock, Trash2, X } from "lucide-react";
import { Button } from "../ui/button";
import { SellerProductDetailInfo } from "./SellerProductDetailInfo";
import { SellerProductGallery } from "./SellerProductGallery";
import { SellerProductSkuTable } from "./SellerProductSkuTable";
import type { SellerProduct } from "../../types/sellerProductType";

type SellerProductDetailDialogProps = {
  product: SellerProduct | null;
  open: boolean;
  onClose: () => void;
  onEdit: (product: SellerProduct) => void;
  onDelete: (product: SellerProduct) => void;
  onChangeStatus: (product: SellerProduct) => void;
  categoryName?: string;
};

const STATUS_CONFIG = {
  DRAFT: {
    label: "Bản nháp (DRAFT)",
    classes: "border-amber-200 bg-amber-50 text-amber-800",
  },
  ACTIVE: {
    label: "Đang bán (ACTIVE)",
    classes: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  INACTIVE: {
    label: "Tạm ngưng bán (INACTIVE)",
    classes: "border-slate-300 bg-slate-100 text-slate-800",
  },
  ARCHIVED: {
    label: "Đã lưu trữ (ARCHIVED)",
    classes: "border-purple-200 bg-purple-50 text-purple-800",
  },
} as const;

export function SellerProductDetailDialog({
  product,
  open,
  onClose,
  onEdit,
  onDelete,
  onChangeStatus,
  categoryName,
}: SellerProductDetailDialogProps) {
  if (!open || !product) return null;

  const isArchived = product.status === "ARCHIVED";
  const status = STATUS_CONFIG[product.status];
  const categoryLabel =
    categoryName || (product.categoryId ? "Đã phân loại" : "Chưa phân loại");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 backdrop-blur-sm sm:p-4">
      <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[92vh]">
        <header className="flex min-w-0 items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3 sm:items-center sm:px-6 sm:py-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <span
              className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${status.classes}`}
            >
              {status.label}
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="max-w-[12rem] truncate text-xs font-medium text-slate-500 sm:max-w-none">
              {categoryLabel}
            </span>
          </div>
          <button
            type="button"
            aria-label="Đóng chi tiết sản phẩm"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs text-slate-700 sm:space-y-6 sm:p-6">
          {isArchived && (
            <div className="flex items-center gap-2 rounded-xl border border-purple-200 bg-purple-50 p-3 text-purple-900">
              <Lock className="h-4 w-4 shrink-0 text-purple-700" />
              Sản phẩm đã lưu trữ, chỉ có thể xem thông tin.
            </div>
          )}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
            <SellerProductGallery product={product} />
            <SellerProductDetailInfo product={product} />
          </div>
          <SellerProductSkuTable skus={product.skus ?? []} />
        </div>

        <footer className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50/80 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <button
            type="button"
            onClick={() => {
              onClose();
              onDelete(product);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-left text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">Xóa sản phẩm</span>
          </button>
          <div className="flex flex-wrap justify-end gap-2">
            {!isArchived && (
              <Button
                type="button"
                variant="outline"
                className="w-full text-xs text-slate-700 sm:w-auto"
                onClick={() => {
                  onClose();
                  onChangeStatus(product);
                }}
              >
                <ArrowRightLeft className="text-slate-500" />
                Đổi trạng thái
              </Button>
            )}
            {!isArchived && (
              <Button
                type="button"
                className="w-full bg-emerald-600 text-xs hover:bg-emerald-700 sm:w-auto"
                onClick={() => {
                  onClose();
                  onEdit(product);
                }}
              >
                <Edit3 />
                Chỉnh sửa sản phẩm
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="w-full text-xs text-slate-800 sm:w-auto"
              onClick={onClose}
            >
              Đóng
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
