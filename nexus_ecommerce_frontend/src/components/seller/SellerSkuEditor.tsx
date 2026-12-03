import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { formatNumericInput, normalizeNumericInput } from "../../lib/format";
import type {
  SellerProductSku,
  SellerSkuPayload,
} from "../../types/sellerProductType";

type SellerSkuEditorProps = {
  saving: boolean;
  editingSku: SellerProductSku | null;
  onSubmit: (payload: SellerSkuPayload) => void;
  onCancel: () => void;
};

export function SellerSkuEditor({
  saving,
  editingSku,
  onSubmit,
  onCancel,
}: SellerSkuEditorProps) {
  const [variantName, setVariantName] = useState("");
  const [skuCode, setSkuCode] = useState("");
  const [price, setPrice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const variantRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setVariantName(editingSku?.attributes?.variant ?? "");
    setSkuCode(editingSku?.skuCode ?? "");
    setPrice(editingSku ? String(editingSku.price) : "");
    setFieldErrors({});
  }, [editingSku]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!variantName.trim()) {
      nextErrors.variantName = "Vui lòng nhập tên biến thể.";
    }
    if (!skuCode.trim()) {
      nextErrors.skuCode = "Vui lòng nhập mã SKU.";
    }
    if (!price || Number(price) <= 0) {
      nextErrors.price = "Vui lòng nhập giá bán hợp lệ.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.variantName) {
        variantRef.current?.focus();
      }
      return;
    }

    const payload: SellerSkuPayload = {
      skuCode: skuCode.trim(),
      attributes: { variant: variantName.trim() },
      price: Number(price),
    };
    setFieldErrors({});
    onSubmit(payload);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div>
          <label className="text-xs font-medium text-slate-600">
            Tên biến thể
          </label>
          <Input
            ref={variantRef}
            value={variantName}
            onChange={(event) => {
              setVariantName(event.target.value);
              setFieldErrors((current) => ({ ...current, variantName: "" }));
            }}
            aria-invalid={Boolean(fieldErrors.variantName)}
            className="mt-1 h-9 text-xs"
          />
          {fieldErrors.variantName && (
            <p className="mt-1 text-xs text-danger">
              {fieldErrors.variantName}
            </p>
          )}
        </div>
        <div>
          <label className="text-xs font-medium text-slate-600">Mã SKU</label>
          <Input
            value={skuCode}
            onChange={(event) => {
              setSkuCode(event.target.value);
              setFieldErrors((current) => ({ ...current, skuCode: "" }));
            }}
            aria-invalid={Boolean(fieldErrors.skuCode)}
            className="mt-1 h-9 text-xs"
          />
          {fieldErrors.skuCode && (
            <p className="mt-1 text-xs text-danger">{fieldErrors.skuCode}</p>
          )}
        </div>
        <div>
          <label className="text-xs font-medium text-slate-600">Giá bán</label>
          <Input
            inputMode="decimal"
            value={formatNumericInput(price)}
            onChange={(event) => {
              setPrice(normalizeNumericInput(event.target.value));
              setFieldErrors((current) => ({ ...current, price: "" }));
            }}
            aria-invalid={Boolean(fieldErrors.price)}
            className="mt-1 h-9 text-xs"
          />
          {fieldErrors.price && (
            <p className="mt-1 text-xs text-danger">{fieldErrors.price}</p>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        {editingSku && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Hủy
          </Button>
        )}
        <Button type="submit" disabled={saving}>
          {editingSku ? "Lưu" : "Thêm SKU"}
        </Button>
      </div>
    </form>
  );
}
