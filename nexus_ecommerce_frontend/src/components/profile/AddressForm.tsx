import React from "react";
import { Button } from "../ui/button";
import type { AddressInput } from "../../types/authType";

type AddressFormProps = {
  form: AddressInput;
  editing: boolean;
  saving: boolean;
  onChange: (field: keyof AddressInput, value: string | boolean) => void;
  onCancel: () => void;
  onSubmit: (event: React.FormEvent) => void;
};

export function AddressForm({
  form,
  editing,
  saving,
  onChange,
  onCancel,
  onSubmit,
}: AddressFormProps) {
  return (
    <form
      onSubmit={onSubmit}
      className="rounded-xl border border-border bg-surface p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-extrabold text-heading">
          {editing ? "Chỉnh sửa địa chỉ" : "Thêm địa chỉ"}
        </h3>
        {editing && (
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            className="h-auto px-2 py-1 text-[11px]"
          >
            Huỷ
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Input
          label="Tên gợi nhớ"
          hint="Ví dụ: Nhà riêng, Công ty"
          value={form.label}
          onChange={(value) => onChange("label", value)}
          placeholder="Nhà riêng"
        />
        <Input
          label="Người nhận"
          required
          value={form.recipientName}
          onChange={(value) => onChange("recipientName", value)}
          placeholder="Nguyễn Văn A"
        />
        <Input
          label="Số điện thoại"
          required
          value={form.phone}
          onChange={(value) => onChange("phone", value)}
          placeholder="0901 234 567"
          inputMode="tel"
        />
        <Input
          label="Tỉnh / thành phố"
          required
          value={form.province}
          onChange={(value) => onChange("province", value)}
          placeholder="Hà Nội"
        />
        <Input
          label="Quận / huyện"
          hint="Không bắt buộc"
          value={form.district || ""}
          onChange={(value) => onChange("district", value)}
          placeholder="Cầu Giấy"
        />
        <Input
          label="Phường / xã"
          hint="Không bắt buộc"
          value={form.ward || ""}
          onChange={(value) => onChange("ward", value)}
          placeholder="Dịch Vọng"
        />
        <div className="md:col-span-2">
          <Input
            label="Số nhà, tên đường"
            required
            value={form.addressLine1}
            onChange={(value) => onChange("addressLine1", value)}
            placeholder="Số 12, đường Trần Thái Tông"
          />
        </div>
        <div className="md:col-span-2">
          <Input
            label="Căn hộ, toà nhà hoặc ghi chú giao hàng"
            hint="Không bắt buộc"
            value={form.addressLine2 || ""}
            onChange={(value) => onChange("addressLine2", value)}
            placeholder="Tầng 5, căn 502"
          />
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs text-text-secondary">
        <input
          type="checkbox"
          checked={form.isDefault}
          onChange={(event) => onChange("isDefault", event.target.checked)}
        />
        Đặt làm địa chỉ mặc định
      </label>
      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={saving}
          className="h-auto px-4 py-2 text-xs"
        >
          {saving ? "Đang lưu..." : editing ? "Lưu địa chỉ" : "Thêm địa chỉ"}
        </Button>
      </div>
    </form>
  );
}

function Input({
  label,
  hint,
  required = false,
  value,
  onChange,
  placeholder,
  inputMode,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
}) {
  return (
    <label className="space-y-1 block">
      <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-dark">
        {label}
        {required && <span className="text-danger">*</span>}
        {hint && <span className="font-normal text-muted">({hint})</span>}
      </span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
        required={required}
        className="w-full rounded-lg border border-border-strong bg-white px-3 py-2 text-xs text-heading outline-none placeholder:text-subtle focus:border-primary focus:ring-2 focus:ring-primary/10"
      />
    </label>
  );
}
