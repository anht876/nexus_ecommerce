import React from "react";
import { Check, Tag } from "lucide-react";
import { cn } from "../../lib/utils";
import { formatVnd } from "../../lib/format";
import { describeIneligible } from "../../commerce/voucherEstimate";
import type { Voucher, VoucherEstimate } from "../../types/commerceType";

interface CartVoucherOptionProps {
  voucher: Voucher;
  estimate: VoucherEstimate;
  shopLabel?: string;
  selected: boolean;
  onSelect: (code: string) => void;
}

function headline(voucher: Voucher): string {
  return voucher.kind === "PERCENT"
    ? `Giảm ${voucher.discountValue}%`
    : `Giảm ${formatVnd(voucher.discountValue)}`;
}

export const CartVoucherOption: React.FC<CartVoucherOptionProps> = ({
  voucher,
  estimate,
  shopLabel,
  selected,
  onSelect,
}) => (
  <li>
    <button
      type="button"
      disabled={!estimate.eligible}
      aria-pressed={selected}
      onClick={() => onSelect(voucher.code)}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors",
        selected
          ? "border-primary bg-info-surface"
          : "border-border bg-white hover:border-primary/50",
        !estimate.eligible &&
          "cursor-not-allowed opacity-60 hover:border-border",
      )}
    >
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-info-surface text-primary">
        {selected ? <Check className="size-4" /> : <Tag className="size-4" />}
      </span>
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-heading">
            {headline(voucher)}
          </span>
          <span className="font-mono text-[11px] font-bold text-primary">
            {voucher.code}
          </span>
        </span>
        <span className="block text-[11px] text-muted">
          {voucher.scope === "SHOP"
            ? `Riêng ${shopLabel || voucher.shopName || "cửa hàng"}`
            : "Toàn sàn Nexus"}
          {voucher.minOrderValue > 0 &&
            ` · Đơn từ ${formatVnd(voucher.minOrderValue)}`}
          {voucher.maxDiscount !== undefined &&
            ` · Tối đa ${formatVnd(voucher.maxDiscount)}`}
        </span>
        <span
          className={cn(
            "block text-[11px] font-semibold",
            estimate.eligible ? "text-success" : "text-warning-text",
          )}
        >
          {estimate.eligible
            ? `Giảm ước tính ${formatVnd(estimate.discount)}`
            : describeIneligible(estimate)}
        </span>
      </span>
    </button>
  </li>
);
