import type { RefObject } from "react";
import { SellerProductFormBasic } from "./SellerProductFormBasic";
import { SellerProductFormMedia } from "./SellerProductFormMedia";
import { SellerProductFormSkus, type DraftSku } from "./SellerProductFormSkus";
import type {
  ProductCategory,
  SellerProductDraftImage,
} from "../../types/sellerProductType";

type SellerProductFormContentProps = {
  section: "basic" | "media" | "variants";
  name: string;
  brand: string;
  description: string;
  categoryId: string;
  categories: ProductCategory[];
  errors: Record<string, string>;
  nameRef: RefObject<HTMLInputElement | null>;
  images: SellerProductDraftImage[];
  thumbnailKey: string;
  newImageFile?: File[];
  skuRows: DraftSku[];
  onNameChange: (value: string) => void;
  onFileChange: (files: File[]) => void;
  onAddFile: () => void;
  onBrandChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onRemoveImage: (key: string) => void;
  onSelectThumbnail: (key: string) => void;
  onSkuChange: (key: string, field: keyof DraftSku, value: string) => void;
  onAddSku: () => void;
  onRemoveSku: (key: string) => void;
};

export function SellerProductFormContent({
  section,
  name,
  brand,
  description,
  categoryId,
  categories,
  errors,
  nameRef,
  images,
  thumbnailKey,
  newImageFile,
  skuRows,
  onNameChange,
  onBrandChange,
  onDescriptionChange,
  onCategoryChange,
  onFileChange,
  onAddFile,
  onRemoveImage,
  onSelectThumbnail,
  onSkuChange,
  onAddSku,
  onRemoveSku,
}: SellerProductFormContentProps) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
      {section === "basic" && (
        <SellerProductFormBasic
          name={name}
          brand={brand}
          description={description}
          categoryId={categoryId}
          categories={categories}
          errors={errors}
          nameRef={nameRef}
          onNameChange={onNameChange}
          onBrandChange={onBrandChange}
          onDescriptionChange={onDescriptionChange}
          onCategoryChange={onCategoryChange}
        />
      )}
      {section === "media" && (
        <SellerProductFormMedia
          images={images}
          thumbnailKey={thumbnailKey}
          newImageFile={newImageFile}
          error={errors.images}
          onFileChange={onFileChange}
          onAddFile={onAddFile}
          onRemove={onRemoveImage}
          onSelectThumbnail={onSelectThumbnail}
        />
      )}
      {section === "variants" && (
        <SellerProductFormSkus
          rows={skuRows}
          errors={errors}
          onChange={onSkuChange}
          onAdd={onAddSku}
          onRemove={onRemoveSku}
        />
      )}
    </div>
  );
}
