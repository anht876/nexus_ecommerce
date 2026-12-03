import React, { useState } from "react";
import { Package } from "lucide-react";
import type { CatalogProductDetail } from "../../types/catalogType";

/** Ảnh sản phẩm kèm dải ảnh nhỏ; mỗi ảnh lỗi sẽ tự thay bằng ô trống. */
export const ProductDetailGallery: React.FC<{
  product: CatalogProductDetail;
}> = ({ product }) => {
  const images = (product.images ?? []).filter((image) => image.url);
  const [activeIndex, setActiveIndex] = useState(0);
  const [failed, setFailed] = useState<Record<number, boolean>>({});

  if (images.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-surface text-subtle">
        <Package className="size-10" aria-hidden="true" />
      </div>
    );
  }

  const active = images[Math.min(activeIndex, images.length - 1)];

  return (
    <div className="space-y-2">
      {failed[activeIndex] ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-surface text-subtle">
          <Package className="size-10" aria-hidden="true" />
        </div>
      ) : (
        <img
          src={active.url}
          alt={active.alt_text || product.name || "Ảnh sản phẩm"}
          className="h-48 w-full rounded-xl border border-border object-cover"
          onError={() =>
            setFailed((prev) => ({ ...prev, [activeIndex]: true }))
          }
        />
      )}

      {images.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {images.map((image, index) => (
            <button
              key={image.id || index}
              type="button"
              onClick={() => setActiveIndex(index)}
              aria-label={`Xem ảnh ${index + 1}`}
              aria-current={index === activeIndex}
              className={`size-12 overflow-hidden rounded-lg border ${
                index === activeIndex ? "border-primary" : "border-border"
              }`}
            >
              <img
                src={image.url}
                alt=""
                className="size-full object-cover"
                onError={(event) => {
                  event.currentTarget.style.visibility = "hidden";
                }}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
