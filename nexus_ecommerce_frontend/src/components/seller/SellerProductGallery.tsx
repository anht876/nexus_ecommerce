import { useState } from "react";
import type { SellerProduct } from "../../types/sellerProductType";

type SellerProductGalleryProps = {
  product: SellerProduct;
};

export function SellerProductGallery({ product }: SellerProductGalleryProps) {
  const images = product.images ?? [];
  const [selectedImage, setSelectedImage] = useState(0);
  const activeImage = images[selectedImage];

  return (
    <div className="space-y-3 md:col-span-5">
      <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
        {activeImage?.url ? (
          <>
            <img
              src={activeImage.url}
              alt={activeImage.altText || product.name}
              className="h-full w-full object-cover"
            />
            {activeImage.isPrimary && (
              <span className="absolute left-2 top-2 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white shadow-sm">
                ★ Ảnh đại diện
              </span>
            )}
          </>
        ) : (
          <span className="text-xs text-slate-400">Chưa có hình ảnh</span>
        )}
      </div>
      {images.length > 0 && (
        <div className="grid grid-cols-5 gap-2">
          {images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              onClick={() => setSelectedImage(index)}
              className={`aspect-square overflow-hidden rounded-xl border-2 transition-colors ${
                selectedImage === index
                  ? "border-emerald-500"
                  : "border-slate-200 hover:border-slate-400"
              }`}
            >
              <img
                src={image.url}
                alt={image.altText || product.name}
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
