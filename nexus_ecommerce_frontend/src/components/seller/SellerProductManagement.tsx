import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ConfirmDialog";
import { formatNumber } from "../../lib/format";
import { SellerSkuEditor } from "./SellerSkuEditor";
import type {
  SellerProduct,
  SellerProductImage,
  SellerProductSku,
  SellerSkuPayload,
} from "../../types/sellerProductType";

type SellerProductManagementProps = {
  product: SellerProduct;
  saving: boolean;
  onAddSku: (payload: SellerSkuPayload) => void;
  onUpdateSku: (sku: SellerProductSku, payload: SellerSkuPayload) => void;
  onDeleteSku: (sku: SellerProductSku) => void;
  onDeleteImage: (image: SellerProductImage) => void;
};

export function SellerProductManagement({
  product,
  saving,
  onAddSku,
  onUpdateSku,
  onDeleteSku,
  onDeleteImage,
}: SellerProductManagementProps) {
  const [editingSku, setEditingSku] = useState<SellerProductSku | null>(null);
  const [skuToDelete, setSkuToDelete] = useState<SellerProductSku | null>(null);
  const [imageToDelete, setImageToDelete] = useState<SellerProductImage | null>(
    null,
  );

  if (product.status === "ARCHIVED") return null;

  const handleSkuSubmit = (payload: SellerSkuPayload) => {
    if (editingSku) {
      onUpdateSku(editingSku, payload);
    } else {
      onAddSku(payload);
    }
    setEditingSku(null);
  };

  const startEditingSku = (sku: SellerProductSku) => {
    setEditingSku(sku);
  };

  return (
    <div className="grid min-w-0 gap-4 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:gap-5 sm:p-5 lg:grid-cols-2">
      <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
              Catalog
            </p>
            <h2 className="mt-1 font-extrabold text-heading">SKU / Biến thể</h2>
            <p className="mt-1 text-xs text-muted">
              Mỗi SKU đại diện cho một lựa chọn bán riêng.
            </p>
          </div>
          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary">
            {product.skus?.length ?? 0} SKU
          </span>
        </div>
        <SellerSkuEditor
          saving={saving}
          editingSku={editingSku}
          onSubmit={handleSkuSubmit}
          onCancel={() => setEditingSku(null)}
        />
        <div className="mt-4 space-y-2">
          {product.skus?.map((sku) => (
            <div
              key={sku.id}
              className="flex min-w-0 items-start justify-between gap-2 rounded-lg bg-surface px-3 py-2 text-sm"
            >
              <span className="min-w-0 break-words">
                {sku.attributes?.variant || "Chưa đặt tên biến thể"} ·{" "}
                {sku.skuCode} · {formatNumber(sku.price)} {sku.currency}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Chỉnh sửa SKU ${sku.skuCode}`}
                  onClick={() => startEditingSku(sku)}
                  className="px-2"
                >
                  Sửa
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Xóa SKU ${sku.skuCode}`}
                  onClick={() => setSkuToDelete(sku)}
                  className="px-2"
                >
                  <Trash2 className="text-danger" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="min-w-0 rounded-xl border border-border bg-white p-4">
        <h2 className="font-semibold text-heading">Hình ảnh sản phẩm</h2>
        <p className="mt-1 text-xs text-muted">
          Cập nhật ảnh trong phần chỉnh sửa sản phẩm.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {product.images?.map((image) => (
            <div key={image.id} className="group relative min-w-0">
              <img
                src={image.url}
                alt={image.altText || product.name}
                className="aspect-square w-full rounded-lg object-cover"
              />
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="absolute right-1 top-1 opacity-0 transition-opacity group-hover:opacity-100"
                aria-label="Xóa hình ảnh"
                onClick={() => setImageToDelete(image)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(skuToDelete)}
        title="Xóa SKU?"
        description={`SKU “${skuToDelete?.skuCode ?? ""}” sẽ không còn được sử dụng.`}
        confirmLabel="Xóa SKU"
        onCancel={() => setSkuToDelete(null)}
        onConfirm={() => {
          if (skuToDelete) onDeleteSku(skuToDelete);
          setSkuToDelete(null);
        }}
      />
      <ConfirmDialog
        open={Boolean(imageToDelete)}
        title="Xóa hình ảnh?"
        description="Hình ảnh này sẽ bị xóa khỏi sản phẩm."
        confirmLabel="Xóa hình ảnh"
        onCancel={() => setImageToDelete(null)}
        onConfirm={() => {
          if (imageToDelete) onDeleteImage(imageToDelete);
          setImageToDelete(null);
        }}
      />
    </div>
  );
}
