import { Calendar } from "lucide-react";
import type { SellerProduct } from "../../types/sellerProductType";

type SellerProductDetailInfoProps = {
  product: SellerProduct;
};

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("vi-VN");
}

export function SellerProductDetailInfo({
  product,
}: SellerProductDetailInfoProps) {
  return (
    <div className="flex min-h-full flex-col gap-4 md:col-span-7">
      <div>
        <p className="text-[11px] text-slate-500">
          <span className="font-semibold text-slate-800">
            {product.brand || "Chưa cập nhật thương hiệu"}
          </span>
          <span className="mx-2 text-slate-300">·</span>
          Mã hệ thống: {product.slug || product.id}
        </p>
        <h1 className="mt-1 text-xl font-bold leading-snug text-slate-900">
          {product.name}
        </h1>
      </div>
      <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 text-xs">
        <p className="font-semibold text-slate-800">Tình trạng kho</p>
        <p className="mt-1 text-slate-600">
          {product.inventoryState === "DANG_CON_HANG"
            ? "Đã nhập kho và đang có hàng để bán."
            : product.inventoryState === "HET_HANG"
              ? "Đã nhập kho nhưng hiện không còn hàng khả dụng."
              : product.inventoryState === "CHUA_NHAP_KHO"
                ? "Chưa có hàng được nhập kho."
                : "Chưa có thông tin tồn kho."}
        </p>
      </div>
      <div>
        <h4 className="mb-1.5 font-semibold text-slate-800">Mô tả sản phẩm:</h4>
        <p className="min-h-[4.25rem] whitespace-pre-line rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 leading-relaxed text-slate-600">
          {product.description || "Chưa có mô tả chi tiết cho sản phẩm này."}
        </p>
      </div>
      <div className="flex flex-1 items-end">
        <div className="flex w-full flex-col gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-[11px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            Ngày tạo: {formatDate(product.createdAt)}
          </span>
          <span>Cập nhật: {formatDate(product.updatedAt)}</span>
        </div>
      </div>
    </div>
  );
}
