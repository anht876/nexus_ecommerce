import React from "react";
import { ShieldCheck, TicketPercent, X } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { formatVnd } from "../../lib/format";
import { CartVoucherOption } from "../cart/CartVoucherOption";
import type { RankedVoucher } from "../cart/CartVoucherPicker";
import type { CartTotals, VoucherEstimate } from "../../types/commerceType";
import type { CheckoutPricing } from "../../types/checkoutType";

interface CheckoutSummaryProps {
  totals: CartTotals;
  /** Báo giá từ BE; có thì tổng tiền và giảm giá lấy theo BE. */
  pricing?: CheckoutPricing;
  promotionCode: string;
  onPromotionCodeChange: (value: string) => void;
  onApplyCode: (code?: string) => void;
  onRemoveCode: () => void;
  applying?: boolean;
  codeError?: string;
  submitting?: boolean;
  /** Chưa chọn sản phẩm nào thì không cho đặt hàng. */
  disabled?: boolean;
  rankedVouchers?: RankedVoucher[];
  vouchersLoading?: boolean;
  vouchersError?: string;
  selectedVoucherEstimate?: VoucherEstimate | null;
  shopNames?: Record<string, string>;
  onReloadVouchers?: () => void;
}

export const CheckoutSummary: React.FC<CheckoutSummaryProps> = ({
  totals,
  pricing,
  promotionCode,
  onPromotionCodeChange,
  onApplyCode,
  onRemoveCode,
  applying = false,
  codeError,
  submitting = false,
  disabled = false,
  rankedVouchers = [],
  vouchersLoading = false,
  vouchersError = "",
  selectedVoucherEstimate = null,
  shopNames = {},
  onReloadVouchers,
}) => {
  const discount = pricing ? Number(pricing.discountAmount) : 0;
  const total = pricing ? Number(pricing.totalAmount) : totals.total;
  // Có báo giá thì lấy số của BE để tạm tính − giảm giá = tổng tiền khớp nhau
  // (BE kiểm tra lại giá lúc báo giá nên có thể khác giá lưu trong giỏ).
  const subtotal = pricing ? Number(pricing.subtotalAmount) : totals.subtotal;
  const priceChanged = pricing !== undefined && subtotal !== totals.total;
  const appliedCode = pricing?.promotion?.code;

  return (
    <aside className="h-fit space-y-4 rounded-2xl border border-border bg-white p-5 shadow-xs lg:sticky lg:top-24">
      <h2 className="font-extrabold text-heading">Tóm tắt đơn hàng</h2>
      <div className="space-y-2 text-sm">
        <div className="flex justify-between gap-4 text-text-secondary">
          <span>Tạm tính</span>
          <strong className="text-heading" data-testid="checkout-subtotal">
            {formatVnd(subtotal)}
          </strong>
        </div>
        {totals.savings > 0 && !pricing && (
          <div className="flex justify-between gap-4 text-text-secondary">
            <span>Tiết kiệm</span>
            <strong className="text-success">
              − {formatVnd(totals.savings)}
            </strong>
          </div>
        )}
        {discount > 0 && (
          <div className="flex justify-between gap-4 text-text-secondary">
            <span>Mã {appliedCode}</span>
            <strong className="text-success" data-testid="checkout-discount">
              − {formatVnd(discount)}
            </strong>
          </div>
        )}
        <div className="border-t border-border pt-3">
          <div className="flex justify-between gap-4">
            <span className="font-bold text-heading">Tổng tiền</span>
            <strong
              className="text-lg text-primary"
              data-testid="checkout-total"
            >
              {formatVnd(total)}
            </strong>
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="checkout-promotion-code"
          className="flex items-center gap-1.5 text-sm font-semibold text-heading"
        >
          <TicketPercent className="size-4 text-primary" /> Mã giảm giá
        </label>
        <div className="flex gap-2">
          <Input
            id="checkout-promotion-code"
            value={promotionCode}
            onChange={(event) =>
              onPromotionCodeChange(event.target.value.toUpperCase())
            }
            onKeyDown={(event) => {
              // Enter trong ô mã chỉ áp mã, không gửi cả form thanh toán.
              if (event.key === "Enter") {
                event.preventDefault();
                onApplyCode();
              }
            }}
            placeholder="Nhập mã giảm giá"
            className="font-mono"
            aria-invalid={Boolean(codeError)}
            aria-describedby="checkout-promotion-status"
          />
          {promotionCode && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Bỏ mã giảm giá"
              disabled={applying}
              onClick={onRemoveCode}
            >
              <X />
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={applying || submitting}
            onClick={() => onApplyCode()}
          >
            {applying ? "Đang áp..." : "Áp dụng"}
          </Button>
        </div>
        <p
          id="checkout-promotion-status"
          className="text-xs"
          aria-live="polite"
        >
          {codeError ? (
            <span className="text-danger">{codeError}</span>
          ) : appliedCode && discount > 0 ? (
            <span className="text-success">Đã áp dụng mã {appliedCode}.</span>
          ) : null}
        </p>
        <details className="rounded-xl border border-border bg-surface p-3">
          <summary className="cursor-pointer text-sm font-semibold text-heading">
            Chọn mã khả dụng
          </summary>
          <div className="mt-3 space-y-2">
            {vouchersLoading && (
              <p className="text-xs text-text-secondary">
                Đang tải mã ưu đãi...
              </p>
            )}
            {!vouchersLoading && vouchersError && (
              <div className="flex items-center justify-between gap-2 text-xs text-danger">
                <span>{vouchersError}</span>
                {onReloadVouchers && (
                  <button
                    type="button"
                    onClick={onReloadVouchers}
                    className="font-semibold underline"
                  >
                    Thử lại
                  </button>
                )}
              </div>
            )}
            {!vouchersLoading &&
              !vouchersError &&
              rankedVouchers.length === 0 && (
                <p className="text-xs text-text-secondary">
                  Chưa có mã phù hợp với sản phẩm đã chọn.
                </p>
              )}
            {!vouchersLoading &&
              !vouchersError &&
              rankedVouchers.length > 0 && (
                <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {rankedVouchers.map(({ voucher, estimate }) => (
                    <CartVoucherOption
                      key={voucher.id}
                      voucher={voucher}
                      estimate={estimate}
                      shopLabel={
                        voucher.shopId ? shopNames[voucher.shopId] : undefined
                      }
                      selected={
                        voucher.code.toUpperCase() ===
                        promotionCode.trim().toUpperCase()
                      }
                      onSelect={(code) => {
                        onPromotionCodeChange(code);
                        onApplyCode(code);
                      }}
                    />
                  ))}
                </ul>
              )}
            {selectedVoucherEstimate && !selectedVoucherEstimate.eligible && (
              <p className="text-xs text-warning-text">
                Mã đã chọn cần kiểm tra lại điều kiện trước khi đặt hàng.
              </p>
            )}
          </div>
        </details>
      </div>

      <div className="flex items-start gap-2 rounded-lg bg-surface p-3 text-xs text-text-secondary">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        {priceChanged
          ? "Giá mới nhất đã được cập nhật, có thể khác giá hiển thị trong giỏ hàng."
          : "Giá và tồn kho sẽ được kiểm tra lại trước khi thanh toán."}
      </div>
      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={submitting || applying || disabled}
      >
        {submitting ? "Đang xác nhận..." : "Tiếp tục thanh toán"}
      </Button>
    </aside>
  );
};
