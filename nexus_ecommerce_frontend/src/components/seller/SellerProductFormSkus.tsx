import { Plus, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { formatNumericInput } from "../../lib/format";
import type { ReactNode } from "react";
import type { SellerSkuPayload } from "../../types/sellerProductType";

export type DraftSku = SellerSkuPayload & { key: string; variantName: string };

type SellerProductFormSkusProps = {
  rows: DraftSku[];
  errors: Record<string, string>;
  onChange: (key: string, field: keyof DraftSku, value: string) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
};

export function SellerProductFormSkus({
  rows,
  errors,
  onChange,
  onAdd,
  onRemove,
}: SellerProductFormSkusProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
        <p className="text-xs font-bold text-primary">SKU / Biến thể</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Thêm các phiên bản bán riêng như màu sắc, dung lượng và giá bán ngay
          trong lúc tạo sản phẩm.
        </p>
      </div>
      <div className="space-y-3">
        {rows.map((row, index) => (
          <div
            key={row.key}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-bold text-slate-800">
                Biến thể {index + 1}
              </p>
              {rows.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onRemove(row.key)}
                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 />
                  Xóa
                </Button>
              )}
            </div>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <Field
                label={
                  <>
                    Tên biến thể <span className="text-danger">*</span>
                  </>
                }
                value={row.variantName}
                placeholder="Ví dụ: Đen · 256GB"
                error={errors[`${row.key}.variantName`]}
                onChange={(value) => onChange(row.key, "variantName", value)}
              />
              <Field
                label={
                  <>
                    Mã SKU <span className="text-danger">*</span>
                  </>
                }
                value={row.skuCode}
                placeholder="Ví dụ: IP15PM-256-BLK"
                error={errors[`${row.key}.skuCode`]}
                onChange={(value) => onChange(row.key, "skuCode", value)}
              />
              <Field
                label={
                  <>
                    Giá bán <span className="text-danger">*</span>
                  </>
                }
                value={formatNumericInput(row.price || "")}
                placeholder="Ví dụ: 29990000"
                inputMode="decimal"
                error={errors[`${row.key}.price`]}
                onChange={(value) => onChange(row.key, "price", value)}
              />
              <Field
                label="Giá niêm yết"
                value={formatNumericInput(row.compareAtPrice || "")}
                placeholder="Không bắt buộc"
                inputMode="decimal"
                onChange={(value) => onChange(row.key, "compareAtPrice", value)}
              />
              <Field
                label="Mã vạch"
                value={row.barcode || ""}
                placeholder="Không bắt buộc"
                onChange={(value) => onChange(row.key, "barcode", value)}
              />
            </div>
          </div>
        ))}
      </div>
      <Button type="button" variant="outline" onClick={onAdd}>
        <Plus />
        Thêm SKU / biến thể
      </Button>
    </div>
  );
}

type FieldProps = {
  label: ReactNode;
  value: string;
  placeholder: string;
  error?: string;
  inputMode?: "decimal";
  onChange: (value: string) => void;
};

function Field({
  label,
  value,
  placeholder,
  error,
  inputMode,
  onChange,
}: FieldProps) {
  return (
    <label className="space-y-1.5 text-xs font-semibold text-slate-700">
      {label}
      <Input
        value={value}
        placeholder={placeholder}
        inputMode={inputMode}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
        className={
          error
            ? "border-danger bg-slate-50 text-slate-700 placeholder:text-slate-400"
            : "border-slate-200 bg-slate-50 text-slate-700 placeholder:text-slate-400"
        }
      />
      {error && (
        <span className="block text-[11px] font-normal text-danger">
          {error}
        </span>
      )}
    </label>
  );
}
