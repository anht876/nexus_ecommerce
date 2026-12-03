import React from "react";
import { CartCheckbox } from "./CartCheckbox";

interface CartSelectAllBarProps {
  totalCount: number;
  selectedCount: number;
  onToggleAll: (on: boolean) => void;
}

export const CartSelectAllBar: React.FC<CartSelectAllBarProps> = ({
  totalCount,
  selectedCount,
  onToggleAll,
}) => {
  const allSelected = totalCount > 0 && selectedCount === totalCount;
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-white px-4 py-3 shadow-xs">
      <CartCheckbox
        checked={allSelected}
        indeterminate={selectedCount > 0 && !allSelected}
        disabled={totalCount === 0}
        label="Chọn tất cả sản phẩm"
        onChange={onToggleAll}
      />
      <span className="text-sm font-bold text-heading">
        Chọn tất cả ({totalCount})
      </span>
      <span className="ml-auto text-xs text-muted" aria-live="polite">
        Đã chọn {selectedCount}
      </span>
    </div>
  );
};
