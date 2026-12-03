import { useEffect, useState } from "react";
import { ArrowRight, Check, Loader2, ShieldAlert, X } from "lucide-react";
import type {
  SellerProduct,
  SellerProductStatus,
} from "../../types/sellerProductType";

type SellerProductStatusDialogProps = {
  product: SellerProduct | null;
  open: boolean;
  updating: boolean;
  onClose: () => void;
  onConfirm: (status: SellerProductStatus) => void;
};

const STATUS_OPTIONS: Record<
  SellerProductStatus,
  { label: string; description: string; classes: string }
> = {
  DRAFT: {
    label: "Bản nháp",
    description: "Sản phẩm đang soạn thảo, chưa mở bán.",
    classes: "border-amber-300 bg-amber-50 text-amber-800",
  },
  ACTIVE: {
    label: "Đang bán",
    description: "Sản phẩm hiển thị và có thể được đặt mua.",
    classes: "border-emerald-300 bg-emerald-50 text-emerald-800",
  },
  INACTIVE: {
    label: "Tạm ngưng bán",
    description: "Tạm ẩn sản phẩm khỏi gian hàng.",
    classes: "border-slate-300 bg-slate-100 text-slate-800",
  },
  ARCHIVED: {
    label: "Đã lưu trữ",
    description: "Sản phẩm chỉ còn được xem và không thể chỉnh sửa.",
    classes: "border-purple-300 bg-purple-50 text-purple-800",
  },
};

function getNextStatuses(status: SellerProductStatus) {
  if (status === "DRAFT") return ["ACTIVE"] as SellerProductStatus[];
  if (status === "ACTIVE" || status === "INACTIVE") {
    return ["ACTIVE", "INACTIVE", "ARCHIVED"].filter(
      (nextStatus) => nextStatus !== status,
    ) as SellerProductStatus[];
  }
  return [];
}

export function SellerProductStatusDialog({
  product,
  open,
  updating,
  onClose,
  onConfirm,
}: SellerProductStatusDialogProps) {
  const [selectedStatus, setSelectedStatus] = useState<
    SellerProductStatus | ""
  >("");

  useEffect(() => {
    setSelectedStatus("");
  }, [product, open]);

  if (!open || !product) return null;

  const nextStatuses = getNextStatuses(product.status);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Đổi trạng thái sản phẩm
            </h3>
            <p className="mt-1 text-[11px] text-slate-500">{product.name}</p>
          </div>
          <button
            type="button"
            aria-label="Đóng hộp thoại"
            onClick={onClose}
            disabled={updating}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4 p-5 text-xs text-slate-600">
          {nextStatuses.length === 0 ? (
            <p className="rounded-xl border border-purple-200 bg-purple-50 p-3 text-purple-900">
              Sản phẩm đã lưu trữ và không thể đổi trạng thái.
            </p>
          ) : (
            <>
              <p>Chọn trạng thái mới cho sản phẩm:</p>
              <div className="space-y-2">
                {nextStatuses.map((status) => {
                  const option = STATUS_OPTIONS[status];
                  return (
                    <label
                      key={status}
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors ${
                        selectedStatus === status
                          ? "border-emerald-500 ring-2 ring-emerald-500/20"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="seller-product-status"
                        value={status}
                        checked={selectedStatus === status}
                        onChange={() => setSelectedStatus(status)}
                        className="accent-emerald-600"
                      />
                      <span
                        className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${option.classes}`}
                      >
                        {option.label}
                      </span>
                      <span className="flex-1 text-slate-600">
                        {option.description}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                    </label>
                  );
                })}
              </div>
              {selectedStatus === "ARCHIVED" && (
                <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  Sau khi lưu trữ, sản phẩm sẽ chuyển sang chế độ chỉ xem.
                </p>
              )}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={updating}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Hủy
          </button>
          {nextStatuses.length > 0 && (
            <button
              type="button"
              onClick={() => selectedStatus && onConfirm(selectedStatus)}
              disabled={!selectedStatus || updating}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {updating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {updating ? "Đang đổi trạng thái..." : "Xác nhận đổi"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
