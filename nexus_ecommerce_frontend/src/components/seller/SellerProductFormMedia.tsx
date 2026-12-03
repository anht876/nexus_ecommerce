import { ImagePlus, Star, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import type { SellerProductDraftImage } from "../../types/sellerProductType";

type SellerProductFormMediaProps = {
  images: SellerProductDraftImage[];
  thumbnailKey: string;
  newImageFile?: File[];
  error?: string;
  onFileChange: (files: File[]) => void;
  onAddFile: () => void;
  onRemove: (key: string) => void;
  onSelectThumbnail: (key: string) => void;
};

export function SellerProductFormMedia({
  images,
  thumbnailKey,
  newImageFile,
  error,
  onFileChange,
  onAddFile,
  onRemove,
  onSelectThumbnail,
}: SellerProductFormMediaProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectionError, setSelectionError] = useState("");

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-xs font-semibold text-slate-900">
            Bộ sưu tập hình ảnh sản phẩm <span className="text-danger">*</span>
          </h3>
          <p className="mt-1 text-[11px] text-slate-500">
            Bấm vào biểu tượng ngôi sao để chọn hình ảnh đại diện hiển thị trên
            danh sách sản phẩm.
          </p>
        </div>
        <span className="whitespace-nowrap rounded bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
          {images.length}/5 hình ảnh
        </span>
      </div>

      {error && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-700">
          {error}
        </p>
      )}

      <div className="min-h-44 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap gap-3">
          {images.map((image) => (
            <div
              key={image.key}
              className="group relative h-40 w-40 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
            >
              <img
                src={image.url}
                alt={image.altText || "Hình ảnh sản phẩm"}
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                aria-label="Đặt làm hình ảnh đại diện"
                title="Đặt làm hình ảnh đại diện"
                onClick={() => onSelectThumbnail(image.key)}
                className={`absolute left-2 top-2 rounded-lg p-1.5 text-white shadow-sm ${
                  image.key === thumbnailKey
                    ? "bg-emerald-600"
                    : "bg-slate-900/60 hover:bg-slate-900/80"
                }`}
              >
                <Star className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Xóa hình ảnh"
                title="Xóa hình ảnh"
                onClick={() => onRemove(image.key)}
                className="absolute right-2 top-2 rounded-lg bg-rose-600/90 p-1.5 text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              {image.key === thumbnailKey && (
                <div className="absolute inset-x-0 bottom-0 bg-emerald-600 py-1 text-center text-[9px] font-bold text-white">
                  Ảnh đại diện
                </div>
              )}
            </div>
          ))}
          {images.length === 0 && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-40 w-40 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500 transition-colors hover:border-primary hover:text-primary"
            >
              <ImagePlus className="h-5 w-5 text-slate-400" />
              Thêm hình ảnh
            </button>
          )}
        </div>
      </div>

      {(images.length >= 5 || selectionError) && (
        <p className="text-xs font-medium text-amber-700">
          {selectionError || "Đã đạt giới hạn 5 hình ảnh cho sản phẩm."}
        </p>
      )}
      <div className="space-y-2">
        <label className="text-xs font-semibold text-slate-700">
          Tải ảnh từ thiết bị
        </label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/avif"
            onChange={(event) => {
              const selected = Array.from(event.target.files ?? []);
              if (images.length + selected.length > 5) {
                setSelectionError(
                  "Bạn chỉ có thể thêm tối đa 5 hình ảnh cho một sản phẩm.",
                );
                onFileChange([]);
                event.target.value = "";
                return;
              }
              setSelectionError("");
              onFileChange(selected);
            }}
            disabled={images.length >= 5}
            className="min-w-0 flex-1 bg-slate-50 text-xs"
          />
          <Button
            type="button"
            onClick={onAddFile}
            disabled={!newImageFile?.length || images.length >= 5}
            className="w-full shrink-0 bg-slate-900 text-xs text-white hover:bg-slate-800 sm:w-auto"
          >
            <ImagePlus />
            {images.length >= 5
              ? "Đã đạt giới hạn"
              : `Thêm ${newImageFile?.length ? `${newImageFile.length} ảnh` : "ảnh"}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
