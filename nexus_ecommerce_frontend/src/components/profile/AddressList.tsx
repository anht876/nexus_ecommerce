import { Button } from "../ui/button";
import type { UserAddress } from "../../types/authType";

type AddressListProps = {
  addresses: UserAddress[];
  loading: boolean;
  onEdit: (address: UserAddress) => void;
  onRemove: (address: UserAddress) => void;
};

export function AddressList({
  addresses,
  loading,
  onEdit,
  onRemove,
}: AddressListProps) {
  if (loading) {
    return (
      <div className="py-10 text-center text-xs text-muted">
        Đang tải địa chỉ...
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {addresses.length === 0 && (
        <p className="rounded-xl border border-dashed border-border-strong p-5 text-center text-xs text-muted">
          Bạn chưa lưu địa chỉ nào.
        </p>
      )}
      {addresses.map((address) => (
        <div key={address.id} className="rounded-xl border border-border p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-heading">
                <span>{address.label}</span>
                {address.isDefault && (
                  <span className="rounded-full bg-info-surface px-2 py-0.5 text-[10px] font-bold text-primary">
                    Mặc định
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-text-secondary">
                {address.recipientName} · {address.phone}
              </p>
              <p className="mt-1 text-xs text-muted">
                {[
                  address.addressLine1,
                  address.addressLine2,
                  address.ward,
                  address.district,
                  address.province,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onEdit(address)}
                className="h-auto px-2.5 py-1.5 text-[11px]"
              >
                Sửa
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => onRemove(address)}
                className="h-auto px-2.5 py-1.5 text-[11px] text-danger"
              >
                Xoá
              </Button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
