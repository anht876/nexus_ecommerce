import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { SellerProductFormContent } from "./SellerProductFormContent";
import { normalizeNumericInput } from "../../lib/format";
import type { DraftSku } from "./SellerProductFormSkus";
import type {
  ProductCategory,
  SellerProduct,
  SellerProductDraftImage,
  SellerProductPayload,
  SellerSkuPayload,
} from "../../types/sellerProductType";

type SellerProductFormProps = {
  open: boolean;
  product?: SellerProduct | null;
  categories: ProductCategory[];
  onClose: () => void;
  onSubmit: (
    payload: SellerProductPayload,
    skuRows: DraftSku[],
    imageRows: SellerProductDraftImage[],
  ) => void;
  saving: boolean;
};

type FormSection = "basic" | "media" | "variants";

const sections: Array<{ id: FormSection; label: string }> = [
  { id: "basic", label: "1. Thông tin cơ bản" },
  { id: "media", label: "2. Hình ảnh" },
  { id: "variants", label: "3. SKU / Biến thể" },
];

export function SellerProductForm({
  open,
  product,
  categories,
  onClose,
  onSubmit,
  saving,
}: SellerProductFormProps) {
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [activeSection, setActiveSection] = useState<FormSection>("basic");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [imageRows, setImageRows] = useState<SellerProductDraftImage[]>([]);
  const [newImageFiles, setNewImageFiles] = useState<File[]>([]);
  const [thumbnailKey, setThumbnailKey] = useState("");
  const [skuRows, setSkuRows] = useState<DraftSku[]>([]);
  const imageRowsRef = useRef<SellerProductDraftImage[]>([]);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(product?.name ?? "");
    setBrand(product?.brand ?? "");
    setDescription(product?.description ?? "");
    setCategoryId(product?.categoryId ?? "");
    setActiveSection("basic");
    setFieldErrors({});

    const initialImages =
      product?.images?.map((image) => ({
        key: image.id,
        originalId: image.id,
        url: image.url,
        altText: image.altText ?? undefined,
        isPrimary: image.isPrimary,
      })) ?? [];
    imageRowsRef.current.forEach((image) => {
      if (image.file) URL.revokeObjectURL(image.url);
    });
    imageRowsRef.current = initialImages;
    setImageRows(initialImages);
    setThumbnailKey(
      initialImages.find((image) => image.isPrimary)?.key ??
        initialImages[0]?.key ??
        "",
    );
    setNewImageFiles([]);
    setSkuRows(
      product?.skus?.map((sku) => ({
        key: sku.id,
        variantName: sku.attributes?.variant ?? "",
        skuCode: sku.skuCode,
        price: sku.price,
        compareAtPrice: sku.compareAtPrice ?? undefined,
        barcode: sku.barcode ?? undefined,
      })) ?? [createSku()],
    );
  }, [product, open]);

  useEffect(() => {
    return () => {
      imageRowsRef.current.forEach((image) => {
        if (image.file) URL.revokeObjectURL(image.url);
      });
    };
  }, []);

  const clearError = (key: string) => {
    setFieldErrors((current) => ({ ...current, [key]: "" }));
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = "Vui lòng nhập tên sản phẩm.";
    if (!categoryId) nextErrors.categoryId = "Vui lòng chọn danh mục.";
    if (imageRows.length > 5) {
      nextErrors.images = "Mỗi sản phẩm được phép có tối đa 5 hình ảnh.";
    }
    if (imageRows.length === 0) {
      nextErrors.images = "Vui lòng thêm ít nhất 1 hình ảnh sản phẩm.";
    }
    if (skuRows.length === 0) {
      nextErrors.skus = "Sản phẩm phải có ít nhất 1 biến thể SKU.";
    }
    skuRows.forEach((row) => {
      const numericPrice = Number(row.price);
      if (!row.variantName.trim()) {
        nextErrors[`${row.key}.variantName`] = "Vui lòng nhập tên biến thể.";
      }
      if (!row.skuCode.trim()) {
        nextErrors[`${row.key}.skuCode`] = "Vui lòng nhập mã SKU.";
      }
      if (
        !String(row.price).trim() ||
        !Number.isFinite(numericPrice) ||
        numericPrice <= 0
      ) {
        nextErrors[`${row.key}.price`] = "Vui lòng nhập giá bán hợp lệ.";
      }
    });

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setActiveSection(
        nextErrors.name || nextErrors.categoryId
          ? "basic"
          : nextErrors.images
            ? "media"
            : "variants",
      );
      if (nextErrors.name) nameRef.current?.focus();
      return;
    }

    setFieldErrors({});
    const skus: SellerSkuPayload[] = skuRows.map((row) => ({
      skuCode: row.skuCode.trim(),
      attributes: row.variantName.trim()
        ? { variant: row.variantName.trim() }
        : undefined,
      price: Number(row.price),
      compareAtPrice: row.compareAtPrice
        ? Number(row.compareAtPrice)
        : undefined,
      barcode: row.barcode?.trim() || undefined,
    }));
    const payload: SellerProductPayload = {
      name: name.trim(),
      description: description.trim() || undefined,
      brand: brand.trim() || undefined,
      categoryId: categoryId || undefined,
      ...(product ? {} : { skus }),
    };
    onSubmit(payload, skuRows, imageRows);
  };

  const addImage = () => {
    if (!newImageFiles.length) return;
    if (imageRows.length + newImageFiles.length > 5) {
      setFieldErrors((current) => ({
        ...current,
        images: "Mỗi sản phẩm được phép có tối đa 5 hình ảnh.",
      }));
      setNewImageFiles([]);
      return;
    }
    const addedImages = newImageFiles.map((file, index) => ({
      key: `image-${Date.now()}-${index}`,
      file,
      url: URL.createObjectURL(file),
      isPrimary: imageRows.length === 0 && index === 0,
    }));
    const nextImages = [...imageRows, ...addedImages];
    imageRowsRef.current = nextImages;
    setImageRows(nextImages);
    if (!thumbnailKey && addedImages[0]) setThumbnailKey(addedImages[0].key);
    setNewImageFiles([]);
    clearError("images");
  };

  const removeImage = (key: string) => {
    const removedImage = imageRows.find((image) => image.key === key);
    if (removedImage?.file) URL.revokeObjectURL(removedImage.url);
    const nextImages = imageRows.filter((image) => image.key !== key);
    imageRowsRef.current = nextImages;
    setImageRows(nextImages);
    if (thumbnailKey === key) setThumbnailKey(nextImages[0]?.key ?? "");
  };

  const selectThumbnail = (key: string) => {
    setThumbnailKey(key);
    setImageRows((current) =>
      current.map((image) => ({ ...image, isPrimary: image.key === key })),
    );
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="!flex h-[calc(100dvh-1.5rem)] max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:h-[90vh] sm:max-h-[90vh] sm:w-full">
        <DialogHeader className="border-b border-slate-200 px-4 pb-4 pt-5 sm:px-6 sm:pt-6">
          <DialogTitle className="text-xl font-bold">
            {product ? "Chỉnh sửa sản phẩm" : "Thêm sản phẩm"}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Hoàn thiện thông tin sản phẩm trước khi thêm hình ảnh và biến thể.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/80 px-3 py-2.5 sm:px-6 sm:py-3">
          {sections.map((section) => (
            <button
              key={section.id}
              type="button"
              onClick={() => setActiveSection(section.id)}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-bold transition ${
                activeSection === section.id
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-600 hover:bg-white hover:text-slate-900"
              }`}
            >
              {section.label}
            </button>
          ))}
        </div>
        <form className="flex min-h-0 flex-col" onSubmit={handleSubmit}>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            <SellerProductFormContent
              section={activeSection}
              name={name}
              brand={brand}
              description={description}
              categoryId={categoryId}
              categories={categories}
              errors={fieldErrors}
              nameRef={nameRef}
              images={imageRows}
              thumbnailKey={thumbnailKey}
              newImageFile={newImageFiles}
              skuRows={skuRows}
              onNameChange={(value) => {
                setName(value);
                clearError("name");
              }}
              onBrandChange={setBrand}
              onDescriptionChange={setDescription}
              onCategoryChange={(value) => {
                setCategoryId(value);
                clearError("categoryId");
              }}
              onFileChange={setNewImageFiles}
              onAddFile={addImage}
              onRemoveImage={removeImage}
              onSelectThumbnail={selectThumbnail}
              onSkuChange={(key, field, value) => {
                setSkuRows((current) =>
                  current.map((row) =>
                    row.key === key
                      ? {
                          ...row,
                          [field]:
                            field === "price" || field === "compareAtPrice"
                              ? normalizeNumericInput(value)
                              : value,
                        }
                      : row,
                  ),
                );
                clearError(`${key}.${field}`);
              }}
              onAddSku={() =>
                setSkuRows((current) => [...current, createSku()])
              }
              onRemoveSku={(key) =>
                setSkuRows((current) =>
                  current.filter((row) => row.key !== key),
                )
              }
            />
          </div>
          <DialogFooter className="flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50/80 px-4 py-3 sm:flex-row sm:justify-end sm:px-6 sm:py-4">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={onClose}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={saving || !name.trim()}
              className="w-full bg-emerald-600 text-xs hover:bg-emerald-700 sm:w-auto"
            >
              {saving ? "Đang lưu..." : "Lưu sản phẩm"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function createSku(): DraftSku {
  return {
    key: `draft-${Date.now()}-${Math.random()}`,
    variantName: "",
    skuCode: "",
    price: 0,
  };
}
