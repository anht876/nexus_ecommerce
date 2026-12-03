import React from "react";
import { Button } from "../ui/button";
import { formatVnd } from "../../lib/format";
import type { CartTotals } from "../../types/commerceType";

interface CartSummaryProps {
  totals: CartTotals;
  busy?: boolean;
  /** Mã giảm giá đang áp dụng (ước tính) và số tiền giảm tương ứng. */
  voucherCode?: string;
  voucherDiscount?: number;
  onCheckout: () => void;
}

export const CartSummary: React.FC<CartSummaryProps> = ({
  totals,
  busy = false,
  voucherCode,
  voucherDiscount = 0,
  onCheckout,
}) => {
  const empty = totals.selectedCount === 0;
  const payable = Math.max(0, totals.total - voucherDiscount);
  return (
    <aside
      className="rounded-2xl border border-border bg-white p-5 shadow-xs space-y-4"
      aria-label="Tóm tắt chi phí"
    >
      <h2 className="text-base font-extrabold text-heading">
        Tóm tắt đơn hàng
      </h2>

      <dl className="space-y-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-text-secondary">
            Tạm tính ({totals.selectedQuantity} sản phẩm)
          </dt>
          <dd
            className="font-semibold text-heading"
            data-testid="summary-subtotal"
          >
            {formatVnd(totals.subtotal)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-text-secondary">Tiết kiệm được</dt>
          <dd
            className="font-semibold text-success"
            data-testid="summary-savings"
          >
            {totals.savings > 0
              ? `− ${formatVnd(totals.savings)}`
              : formatVnd(0)}
          </dd>
        </div>
        {voucherCode && voucherDiscount > 0 && (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-text-secondary">
              Mã {voucherCode} <span className="text-[11px]">(ước tính)</span>
            </dt>
            <dd
              className="font-semibold text-success"
              data-testid="summary-voucher"
            >
              − {formatVnd(voucherDiscount)}
            </dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <dt className="font-bold text-heading">Tổng tiền thanh toán</dt>
          <dd
            className="text-lg font-extrabold text-primary"
            data-testid="summary-total"
          >
            {formatVnd(payable)}
          </dd>
        </div>
      </dl>

      <p className="text-[11px] text-muted">
        {voucherCode
          ? "Chưa gồm phí vận chuyển. Số tiền giảm chính thức được xác nhận ở bước thanh toán."
          : "Chưa gồm phí vận chuyển và mã giảm giá. Các khoản này được tính ở bước thanh toán."}
      </p>

      <Button
        type="button"
        size="lg"
        className="w-full"
        disabled={empty || busy}
        onClick={onCheckout}
      >
        Tiến hành thanh toán
        {totals.selectedCount > 0 ? ` (${totals.selectedCount})` : ""}
      </Button>
      {empty && (
        <p className="text-center text-[11px] text-muted">
          Chọn ít nhất một sản phẩm để thanh toán.
        </p>
      )}
    </aside>
  );
};
