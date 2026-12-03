import React, { useMemo } from "react";
import { CartSummary } from "./CartSummary";
import { CartVoucherPicker } from "./CartVoucherPicker";
import { estimateVoucher, rankVouchers } from "../../commerce/voucherEstimate";
import { useVouchers } from "../../hooks/useVouchers";
import {
  clearSelectedVoucher,
  selectVoucherCode,
  useSelectedVoucherCode,
} from "../../store/voucherSelectionStore";
import type { CartLine, CartTotals } from "../../types/commerceType";

interface CartSidebarProps {
  lines: CartLine[];
  selected: ReadonlySet<string>;
  totals: CartTotals;
  onCheckout: () => void;
}

/**
 * Cột phải của giỏ hàng: chọn mã giảm giá + tóm tắt chi phí.
 * Giảm giá ở đây chỉ là ước tính; không gọi `POST /checkout/quote` vì API đó giữ chỗ
 * (RESERVED) một lượt dùng mã, xem trước nhiều lần sẽ làm hết lượt của người mua.
 */
export const CartSidebar: React.FC<CartSidebarProps> = ({
  lines,
  selected,
  totals,
  onCheckout,
}) => {
  const { vouchers, loading, errorMessage, reload } = useVouchers();
  const selectedCode = useSelectedVoucherCode();

  const ranked = useMemo(
    () => rankVouchers(vouchers, lines, selected),
    [vouchers, lines, selected],
  );

  const selectedVoucher = useMemo(
    () =>
      vouchers.find((voucher) => voucher.code.toUpperCase() === selectedCode),
    [vouchers, selectedCode],
  );
  const selectedEstimate = useMemo(
    () =>
      selectedVoucher
        ? estimateVoucher(selectedVoucher, lines, selected)
        : null,
    [selectedVoucher, lines, selected],
  );

  const shopNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const line of lines) names[line.seller.id] = line.seller.name;
    return names;
  }, [lines]);

  return (
    <div className="space-y-4 lg:sticky lg:top-24">
      <CartVoucherPicker
        ranked={ranked}
        loading={loading}
        errorMessage={errorMessage}
        selectedCode={selectedCode}
        selectedEstimate={selectedEstimate}
        shopNames={shopNames}
        onSelect={selectVoucherCode}
        onClear={clearSelectedVoucher}
        onReload={reload}
      />
      <CartSummary
        totals={totals}
        voucherCode={selectedEstimate?.eligible ? selectedCode : undefined}
        voucherDiscount={
          selectedEstimate?.eligible ? selectedEstimate.discount : 0
        }
        onCheckout={onCheckout}
      />
    </div>
  );
};
