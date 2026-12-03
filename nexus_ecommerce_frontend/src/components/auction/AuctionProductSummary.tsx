import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  ShieldCheck,
  Store,
  Star,
} from "lucide-react";
import { Button } from "../ui/button";
import type { Product } from "../../api/productApi";

type Props = {
  product?: Product;
  skuLabel: string;
  sellerId: string;
  onOpenReputation: (sellerId: string) => void;
};

export function AuctionProductSummary({
  product,
  skuLabel,
  sellerId,
  onOpenReputation,
}: Props) {
  const productName = product?.name || "Sản phẩm đấu giá";
  const sellerName = product?.seller || "Người bán";
  const description =
    product?.description || "Thông tin sản phẩm đang được cập nhật.";
  const rating = product?.rating || 0;
  const reviewCount = product?.reviewCount || 0;
  const [selectedImage, setSelectedImage] = useState(product?.images[0] || "");

  useEffect(() => {
    setSelectedImage(product?.images[0] || "");
  }, [product?.id, product?.images]);

  return (
    <section className="space-y-5">
      <div className="overflow-hidden rounded-xl border border-border bg-slate-50">
        <div className="flex aspect-[4/3] items-center justify-center">
          {selectedImage ? (
            <img
              src={selectedImage}
              alt={productName}
              className="h-full w-full object-cover"
              onError={() => setSelectedImage("")}
            />
          ) : (
            <p className="text-sm text-muted">Chưa có ảnh sản phẩm</p>
          )}
        </div>
        {product?.images && product.images.length > 1 && (
          <div className="flex gap-2 overflow-x-auto border-t border-border bg-white p-3">
            {product.images.map((image, index) => (
              <button
                key={`${image}-${index}`}
                type="button"
                onClick={() => setSelectedImage(image)}
                className={`size-16 shrink-0 overflow-hidden rounded-lg border-2 ${selectedImage === image ? "border-primary" : "border-border"}`}
                aria-label={`Xem ảnh ${index + 1}`}
              >
                <img src={image} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
      <div>
        <h1 className="text-2xl font-black leading-tight text-heading md:text-3xl">
          {productName}
        </h1>
        <p className="mt-3 border-b border-border pb-4 text-sm text-text-secondary">
          Mã SKU: <span className="font-semibold text-heading">{skuLabel}</span>
          <span className="mx-2">·</span>
          {product?.category || "Sản phẩm cao cấp"}
        </p>
      </div>

      <div>
        <h2 className="text-sm font-semibold text-heading">Mô tả sản phẩm</h2>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          {description}
        </p>
      </div>

      <section className="rounded-xl border border-border bg-white p-4">
        <div className="flex items-start gap-3">
          <div
            className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-slate-500"
            aria-label={`Avatar của ${sellerName}`}
          >
            <Store className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-heading">{sellerName}</h2>
            <p className="mt-1 flex items-center gap-1 text-xs text-text-secondary">
              <Star className="size-3.5 fill-amber-400 text-amber-400" />
              {rating ? rating.toFixed(1) : "Chưa có"} / 5<span>·</span>
              {reviewCount ? `${reviewCount} đánh giá` : "Chưa có đánh giá"}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-xs text-sky-700">
                <BadgeCheck className="size-3.5" /> Đã xác minh
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs text-emerald-700">
                <ShieldCheck className="size-3.5" /> Người bán uy tín
              </span>
            </div>
          </div>
        </div>
        <div className="my-4 border-y border-border" />
        <Button
          variant="outline"
          className="w-full"
          onClick={() => onOpenReputation(sellerId)}
        >
          Xem hồ sơ người bán
          <ArrowUpRight />
        </Button>
      </section>
    </section>
  );
}
