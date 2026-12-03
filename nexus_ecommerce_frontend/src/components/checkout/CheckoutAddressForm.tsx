import React from "react";
import { Check, MapPin, Plus } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import type { UserAddress } from "../../types/authType";
import type { CheckoutAddressForm as AddressForm } from "../../types/checkoutType";

interface CheckoutAddressFormProps {
  value: AddressForm;
  savedAddresses: UserAddress[];
  selectedAddressId: string | null;
  loading: boolean;
  onChange: (field: keyof AddressForm, value: string) => void;
  onSelectAddress: (address: UserAddress | null) => void;
  errors: Partial<Record<keyof AddressForm, string>>;
}

export const CheckoutAddressForm: React.FC<CheckoutAddressFormProps> = ({
  value,
  savedAddresses,
  selectedAddressId,
  loading,
  onChange,
  onSelectAddress,
  errors,
}) => {
  const isNewAddress = selectedAddressId === null;

  return (
    <section className="rounded-2xl border border-border bg-white p-5 shadow-xs">
      <div className="mb-5 flex items-center gap-3">
        <span className="rounded-full bg-primary/10 p-2 text-primary">
          <MapPin className="h-5 w-5" />
        </span>
        <div>
          <h2 className="font-extrabold text-heading">Thông tin nhận hàng</h2>
          <p className="text-xs text-text-secondary">
            Chọn địa chỉ đã lưu hoặc nhập địa chỉ mới.
          </p>
        </div>
      </div>

      {loading && (
        <p className="mb-4 rounded-lg bg-surface px-3 py-2 text-sm text-text-secondary">
          Đang tải địa chỉ đã lưu...
        </p>
      )}

      {savedAddresses.length > 0 && (
        <div className="mb-5 space-y-3">
          <p className="text-sm font-bold text-heading">Địa chỉ đã lưu</p>
          <div className="grid gap-3">
            {savedAddresses.map((address) => {
              const isSelected = selectedAddressId === address.id;
              return (
                <button
                  key={address.id}
                  type="button"
                  onClick={() => onSelectAddress(address)}
                  className={`flex w-full items-start justify-between gap-3 rounded-xl border p-4 text-left transition-colors ${
                    isSelected
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/50"
                  }`}
                  aria-pressed={isSelected}
                >
                  <span>
                    <span className="flex items-center gap-2 font-bold text-heading">
                      {address.label}
                      {address.isDefault && (
                        <span className="rounded-full bg-info-surface px-2 py-0.5 text-[10px] text-primary">
                          Mặc định
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block text-xs text-text-secondary">
                      {address.recipientName} · {address.phone}
                    </span>
                    <span className="mt-1 block text-xs text-muted">
                      {[
                        address.addressLine1,
                        address.addressLine2,
                        address.ward,
                        address.district,
                        address.province,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  </span>
                  {isSelected && (
                    <Check className="mt-1 h-5 w-5 shrink-0 text-primary" />
                  )}
                </button>
              );
            })}
          </div>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => onSelectAddress(null)}
          >
            <Plus className="h-4 w-4" />
            Nhập địa chỉ khác
          </Button>
        </div>
      )}

      <div className="grid gap-4 border-t border-border pt-5 md:grid-cols-2">
        <label className="space-y-1 text-sm font-semibold text-heading">
          Người nhận{isNewAddress && <span className="text-danger"> *</span>}
          <Input
            value={value.recipientName}
            onChange={(event) => onChange("recipientName", event.target.value)}
            placeholder="Nguyễn Văn A"
          />
          {errors.recipientName && (
            <p className="text-xs font-normal text-danger">
              {errors.recipientName}
            </p>
          )}
        </label>
        <label className="space-y-1 text-sm font-semibold text-heading">
          Số điện thoại{isNewAddress && <span className="text-danger"> *</span>}
          <Input
            type="tel"
            value={value.phone}
            onChange={(event) => onChange("phone", event.target.value)}
            placeholder="090 123 4567"
          />
          {errors.phone && (
            <p className="text-xs font-normal text-danger">{errors.phone}</p>
          )}
        </label>
        <label className="space-y-1 text-sm font-semibold text-heading md:col-span-2">
          Địa chỉ{isNewAddress && <span className="text-danger"> *</span>}
          <Input
            value={value.addressLine1}
            onChange={(event) => onChange("addressLine1", event.target.value)}
            placeholder="Số nhà, tên đường"
          />
          {errors.addressLine1 && (
            <p className="text-xs font-normal text-danger">
              {errors.addressLine1}
            </p>
          )}
        </label>
        <label className="space-y-1 text-sm font-semibold text-heading md:col-span-2">
          Địa chỉ bổ sung
          <Textarea
            value={value.addressLine2}
            onChange={(event) => onChange("addressLine2", event.target.value)}
            placeholder="Tòa nhà, căn hộ, ghi chú giao hàng"
            rows={2}
          />
        </label>
        <label className="space-y-1 text-sm font-semibold text-heading">
          Quận / huyện{isNewAddress && <span className="text-danger"> *</span>}
          <Input
            value={value.district}
            onChange={(event) => onChange("district", event.target.value)}
            placeholder="Quận 1"
          />
          {errors.district && (
            <p className="text-xs font-normal text-danger">{errors.district}</p>
          )}
        </label>
        <label className="space-y-1 text-sm font-semibold text-heading">
          Tỉnh / thành phố
          {isNewAddress && <span className="text-danger"> *</span>}
          <Input
            value={value.city}
            onChange={(event) => onChange("city", event.target.value)}
            placeholder="Hồ Chí Minh"
          />
          {errors.city && (
            <p className="text-xs font-normal text-danger">{errors.city}</p>
          )}
        </label>
        <label className="space-y-1 text-sm font-semibold text-heading">
          Mã bưu chính
          <Input
            value={value.postalCode}
            onChange={(event) => onChange("postalCode", event.target.value)}
            placeholder="700000"
          />
        </label>
      </div>
    </section>
  );
};
