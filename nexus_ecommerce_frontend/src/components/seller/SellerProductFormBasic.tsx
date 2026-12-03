import type { RefObject } from "react";
import { Info } from "lucide-react";
import { Input } from "../ui/input";
import type { ProductCategory } from "../../types/sellerProductType";

type SellerProductFormBasicProps = {
  name: string;
  brand: string;
  description: string;
  categoryId: string;
  categories: ProductCategory[];
  errors: Record<string, string>;
  nameRef: RefObject<HTMLInputElement | null>;
  onNameChange: (value: string) => void;
  onBrandChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
};

export function SellerProductFormBasic({
  name,
  brand,
  description,
  categoryId,
  categories,
  errors,
  nameRef,
  onNameChange,
  onBrandChange,
  onDescriptionChange,
  onCategoryChange,
}: SellerProductFormBasicProps) {
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm font-semibold sm:col-span-2">
          Tên sản phẩm <span className="text-danger">*</span>
          <Input
            ref={nameRef}
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            placeholder="Ví dụ: Điện thoại thông minh"
            aria-invalid={Boolean(errors.name)}
            className={
              errors.name
                ? "border-danger bg-slate-50 text-slate-700 placeholder:text-slate-400 focus-visible:ring-danger/30"
                : "border-slate-200 bg-slate-50 text-slate-700 placeholder:text-slate-400"
            }
          />
          {errors.name && (
            <p className="text-xs font-normal text-danger">{errors.name}</p>
          )}
        </label>
        <label className="space-y-1.5 text-sm font-semibold">
          Danh mục <span className="text-danger">*</span>
          <select
            value={categoryId}
            onChange={(event) => onCategoryChange(event.target.value)}
            aria-invalid={Boolean(errors.categoryId)}
            className={`h-10 w-full rounded-lg border px-3 text-sm font-normal text-slate-700 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20 ${errors.categoryId ? "border-danger bg-slate-50" : "border-slate-200 bg-slate-50"}`}
          >
            <option value="">Chọn danh mục</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
          {errors.categoryId && (
            <p className="text-xs font-normal text-danger">
              {errors.categoryId}
            </p>
          )}
        </label>
        <label className="space-y-1.5 text-sm font-semibold">
          Thương hiệu
          <Input
            value={brand}
            onChange={(event) => onBrandChange(event.target.value)}
            placeholder="Apple, Sony, Samsung..."
            className="border-slate-200 bg-slate-50 text-slate-700 placeholder:text-slate-400"
          />
        </label>
      </div>
      <label className="block space-y-1.5 text-sm font-semibold">
        Mô tả sản phẩm
        <textarea
          value={description}
          onChange={(event) => onDescriptionChange(event.target.value)}
          rows={5}
          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-normal text-slate-700 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20"
          placeholder="Nhập thông tin giới thiệu, thông số nổi bật, tính năng chính của sản phẩm..."
        />
      </label>
      <div className="flex gap-2 rounded-xl border border-primary/20 bg-primary/5 p-4 text-xs leading-relaxed text-muted">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p>
          <span className="font-semibold text-text">
            Quy tắc vòng đời sản phẩm:
          </span>{" "}
          Khi mới tạo, sản phẩm khởi tạo ở trạng thái{" "}
          <strong>DRAFT (Bản nháp)</strong>. Sau khi hoàn tất thông tin và SKU,
          bạn có thể chuyển trạng thái sang <strong>ACTIVE (Đang bán)</strong>{" "}
          tại màn hình danh sách.
        </p>
      </div>
    </div>
  );
}
