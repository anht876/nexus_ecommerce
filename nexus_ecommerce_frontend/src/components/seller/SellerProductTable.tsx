import {
  ArrowRightLeft,
  Edit3,
  Eye,
  Layers,
  Package,
  Trash2,
} from "lucide-react";
import { formatNumber } from "../../lib/format";
import type {
  SellerProduct,
  SellerProductStatus,
} from "../../types/sellerProductType";

type SellerProductTableProps = {
  items: SellerProduct[];
  onEdit: (product: SellerProduct) => void;
  onStatusChange: (product: SellerProduct) => void;
  onDelete: (product: SellerProduct) => void;
  onManage: (product: SellerProduct) => void;
  onViewDetails?: (product: SellerProduct) => void;
};

const STATUS_CONFIG: Record<
  SellerProductStatus,
  { label: string; bg: string; text: string; border: string }
> = {
  DRAFT: {
    label: "Bản nháp",
    bg: "bg-amber-50",
    text: "text-amber-800",
    border: "border-amber-200",
  },
  ACTIVE: {
    label: "Đang bán",
    bg: "bg-emerald-50",
    text: "text-emerald-800",
    border: "border-emerald-200",
  },
  INACTIVE: {
    label: "Tạm ngưng",
    bg: "bg-slate-100",
    text: "text-slate-800",
    border: "border-slate-300",
  },
  ARCHIVED: {
    label: "Đã lưu trữ",
    bg: "bg-purple-50",
    text: "text-purple-800",
    border: "border-purple-200",
  },
};

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SellerProductTable({
  items,
  onEdit,
  onStatusChange,
  onDelete,
  onManage,
  onViewDetails,
}: SellerProductTableProps) {
  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      <div className="max-w-full overflow-x-auto">
        <table
          className="w-full min-w-[980px] border-collapse text-left text-xs"
          data-testid="seller-product-table"
        >
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
              <th className="px-4 py-3 font-semibold">Tên sản phẩm</th>
              <th className="px-3 py-3 font-semibold">Danh mục</th>
              <th className="px-3 py-3 text-center font-semibold">
                Trạng thái
              </th>
              <th className="px-3 py-3 text-center font-semibold">
                Số lượng SKU / biến thể
              </th>
              <th className="px-3 py-3 text-center font-semibold">Kho</th>
              <th className="px-3 py-3 text-right font-semibold">
                Ngày cập nhật
              </th>
              <th className="px-4 py-3 text-right font-semibold">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((product) => {
              const badge = STATUS_CONFIG[product.status];
              const images = product.images ?? [];
              const skus = product.skus ?? [];
              const thumbnail =
                images.find((image) => image.isPrimary) ?? images[0];
              const isArchived = product.status === "ARCHIVED";

              return (
                <tr
                  key={product.id}
                  className="transition-colors hover:bg-slate-50/70"
                >
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                        {thumbnail?.url ? (
                          <img
                            src={thumbnail.url}
                            alt={product.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Package className="h-5 w-5 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="max-w-[14rem] truncate font-bold text-slate-800 sm:max-w-xs">
                          {product.name}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {product.brand || "Chưa cập nhật thương hiệu"}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3.5 text-slate-600">
                    {product.categoryId ? "Đã phân loại" : "Chưa phân loại"}
                  </td>
                  <td className="px-3 py-3.5 text-center">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-1 text-[10px] font-semibold ${badge.bg} ${badge.text} ${badge.border}`}
                    >
                      {badge.label}
                    </span>
                  </td>
                  <td className="px-3 py-3.5 text-center text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-slate-400" />
                      {formatNumber(skus.length)}
                    </span>
                  </td>
                  <td className="px-3 py-3.5 text-center">
                    <span
                      className={`inline-flex rounded-md px-2 py-1 text-[10px] font-semibold ${
                        product.inventoryState === "DANG_CON_HANG"
                          ? "bg-emerald-50 text-emerald-700"
                          : product.inventoryState === "HET_HANG"
                            ? "bg-rose-50 text-rose-700"
                            : product.inventoryState === "CHUA_NHAP_KHO"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {product.inventoryState === "DANG_CON_HANG"
                        ? "Còn hàng"
                        : product.inventoryState === "HET_HANG"
                          ? "Hết hàng"
                          : product.inventoryState === "CHUA_NHAP_KHO"
                            ? "Chưa nhập kho"
                            : "Chưa xác định"}
                    </span>
                  </td>
                  <td className="px-3 py-3.5 text-right text-slate-500">
                    {formatDate(product.updatedAt)}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        title="Xem thông tin chi tiết"
                        aria-label={`Xem ${product.name}`}
                        onClick={() => (onViewDetails ?? onManage)(product)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      {!isArchived && (
                        <button
                          type="button"
                          title="Đổi trạng thái sản phẩm"
                          onClick={() => onStatusChange(product)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5 text-slate-500" />
                          <span>Đổi trạng thái</span>
                        </button>
                      )}
                      {!isArchived && (
                        <button
                          type="button"
                          title="Chỉnh sửa sản phẩm"
                          aria-label={`Chỉnh sửa ${product.name}`}
                          onClick={() => onEdit(product)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        title="Xóa sản phẩm"
                        aria-label={`Xóa ${product.name}`}
                        onClick={() => onDelete(product)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
