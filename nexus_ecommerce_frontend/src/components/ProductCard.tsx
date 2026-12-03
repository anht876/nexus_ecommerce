import React from "react";
import { Star } from "lucide-react";
import { formatNumber, formatVnd } from "../lib/format";
import type { Product } from "../api/productApi";

type ProductCardProps = {
  product: Product;
  onOpenProduct: (id: string) => void;
};

/** Ngay dang san pham; tranh hien chuoi ISO tho tren the. */
function formatDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("vi-VN");
}

export function ProductCard({ product, onOpenProduct }: ProductCardProps) {
  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-white transition hover:-translate-y-0.5 hover:shadow-md">
      <button
        onClick={() => onOpenProduct(product.id)}
        className="block aspect-[4/3] w-full overflow-hidden bg-slate-100 text-left"
      >
        {product.images[0] ? (
          <img
            src={product.images[0]}
            alt={product.name}
            className="h-full w-full object-cover transition hover:scale-105"
          />
        ) : (
          <span className="grid h-full place-items-center text-xs text-muted">
            Chưa có hình ảnh
          </span>
        )}
      </button>
      <div className="min-w-0 space-y-2 p-2 sm:p-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <span className="max-w-full break-words rounded bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800">
            {product.tag}
          </span>
          {product.stock !== null && (
            <span
              className={`text-[10px] font-bold ${product.stock > 0 ? "text-emerald-700" : "text-rose-600"}`}
            >
              {product.stock > 0
                ? `Còn ${formatNumber(product.stock)}`
                : "Hết hàng"}
            </span>
          )}
        </div>
        <p className="line-clamp-2 break-words text-[11px] text-muted">
          {product.category} · {product.brand}
        </p>
        <button
          onClick={() => onOpenProduct(product.id)}
          className="line-clamp-2 min-h-10 text-left text-sm font-extrabold text-heading hover:text-primary"
        >
          {product.name}
        </button>
        <div className="flex items-center gap-1 text-xs text-amber-600">
          {product.rating > 0 ? (
            <>
              <Star size={13} fill="currentColor" /> {product.rating.toFixed(1)}{" "}
              <span className="text-muted">
                ({formatNumber(product.reviewCount)})
              </span>
            </>
          ) : (
            <span className="text-muted">Chưa có đánh giá</span>
          )}
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="break-words text-base font-black text-heading">
            {formatVnd(product.price)}
          </span>
          {product.oldPrice != null && product.oldPrice > product.price && (
            <span className="text-xs text-subtle line-through">
              {formatVnd(product.oldPrice)}
            </span>
          )}
        </p>
        <p className="line-clamp-2 break-words text-[11px] text-muted">
          Người bán: {product.seller}
        </p>
        <p className="break-words text-[10px] text-muted">
          {product.soldCount != null ? `Độ phổ biến ${product.soldCount}` : ""}
          {product.createdAt
            ? ` · cập nhật ${formatDate(product.createdAt)}`
            : ""}
        </p>
        <button
          onClick={() => onOpenProduct(product.id)}
          className="w-full rounded-lg bg-primary py-2.5 text-xs font-bold text-white hover:bg-primary-hover"
        >
          Xem chi tiết
        </button>
      </div>
    </article>
  );
}
