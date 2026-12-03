import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Gift,
  ShoppingCart,
  Tag,
  Truck,
} from "lucide-react";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";
import { formatDate, formatVnd } from "../lib/format";
import { getVoucherStatus } from "../commerce/voucherUtils";
import type { Voucher, VoucherKind } from "../types/commerceType";

interface VoucherCardProps {
  voucher: Voucher;
  copied: boolean;
  onCopy: (code: string) => void;
  /** Chọn mã để áp vào giỏ hàng. Không truyền thì ẩn nút "Dùng ngay". */
  onUse?: (code: string) => void;
}

const KIND_ICON: Record<
  VoucherKind,
  React.ComponentType<{ className?: string }>
> = {
  PERCENT: Tag,
  FIXED: Gift,
  FREESHIP: Truck,
};

function headline(voucher: Voucher): string {
  switch (voucher.kind) {
    case "PERCENT":
      return `Giảm ${voucher.discountValue}%`;
    case "FIXED":
      return `Giảm ${formatVnd(voucher.discountValue)}`;
    case "FREESHIP":
      return `Giảm ${formatVnd(voucher.discountValue)} phí giao hàng`;
  }
}

function scopeLabel(voucher: Voucher): string {
  if (voucher.kind === "FREESHIP") return "Ưu đãi vận chuyển";
  return voucher.scope === "SHOP" && voucher.shopName
    ? `Riêng ${voucher.shopName}`
    : "Toàn sàn Nexus";
}

export const VoucherCard: React.FC<VoucherCardProps> = ({
  voucher,
  copied,
  onCopy,
  onUse,
}) => {
  const [showConditions, setShowConditions] = useState(false);
  const status = getVoucherStatus(voucher);
  const Icon = KIND_ICON[voucher.kind];
  const isExpired = status === "EXPIRED";
  const isUpcoming = status === "UPCOMING";
  const canCopy = !isExpired && !isUpcoming;
  const conditionsId = `voucher-conditions-${voucher.id}`;

  return (
    <article
      className={cn(
        "bg-white rounded-2xl border border-border p-4 shadow-xs flex flex-col justify-between gap-3",
        isExpired && "opacity-60",
      )}
      aria-label={`Mã ${voucher.code}`}
    >
      <div className="space-y-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
          <span className="min-w-0 break-words flex items-center gap-1.5 font-semibold">
            <Icon className="w-3.5 h-3.5 text-primary" />
            {scopeLabel(voucher)}
          </span>
          {status === "EXPIRING" && (
            <span className="rounded-full bg-warning-surface border border-warning-border px-2 py-0.5 font-bold text-warning-text">
              Sắp hết hạn
            </span>
          )}
          {status === "UPCOMING" && (
            <span className="rounded-full bg-info-surface border border-info-border px-2 py-0.5 font-bold text-primary">
              Sắp diễn ra
            </span>
          )}
          {isExpired && (
            <span className="rounded-full bg-surface border border-border px-2 py-0.5 font-bold text-muted">
              Đã hết hạn
            </span>
          )}
        </div>

        <div>
          <h3 className="break-words font-extrabold text-base text-heading">
            {headline(voucher)}
          </h3>
          <p className="break-words text-xs text-text-secondary">
            {voucher.title}
          </p>
        </div>

        <ul className="space-y-0.5 break-words text-[11px] text-muted">
          <li>
            {voucher.minOrderValue > 0
              ? `Đơn tối thiểu ${formatVnd(voucher.minOrderValue)}`
              : "Không yêu cầu đơn tối thiểu"}
          </li>
          {voucher.maxDiscount !== undefined && (
            <li>Giảm tối đa {formatVnd(voucher.maxDiscount)}</li>
          )}
          <li>
            {isUpcoming
              ? `Có hiệu lực từ ${formatDate(voucher.startsAt)}`
              : `Hạn dùng đến ${formatDate(voucher.endsAt)}`}
          </li>
        </ul>
      </div>

      <div className="pt-2 border-t border-border space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="max-w-full break-words rounded bg-info-surface px-2 py-1 font-mono text-sm font-bold text-primary">
            {voucher.code}
          </span>
          <Button
            type="button"
            size="sm"
            variant={copied ? "ghost" : "outline"}
            disabled={!canCopy}
            onClick={() => onCopy(voucher.code)}
            aria-label={`Sao chép mã ${voucher.code}`}
          >
            {copied ? <Check className="text-success" /> : <Copy />}
            {copied ? "Đã sao chép" : "Sao chép"}
          </Button>
        </div>

        {onUse && voucher.kind !== "FREESHIP" && (
          <Button
            type="button"
            size="sm"
            className="w-full"
            disabled={!canCopy}
            onClick={() => onUse(voucher.code)}
            aria-label={`Dùng mã ${voucher.code} cho giỏ hàng`}
          >
            <ShoppingCart />
            Dùng ngay
          </Button>
        )}

        <button
          type="button"
          className="flex w-full items-center justify-between text-xs font-semibold text-muted hover:text-heading cursor-pointer"
          aria-expanded={showConditions}
          aria-controls={conditionsId}
          onClick={() => setShowConditions((open) => !open)}
        >
          Xem điều kiện
          <ChevronDown
            className={cn(
              "w-4 h-4 transition-transform",
              showConditions && "rotate-180",
            )}
          />
        </button>
        {showConditions && (
          <ul
            id={conditionsId}
            className="list-disc pl-4 text-[11px] text-muted space-y-0.5"
          >
            {voucher.conditions.map((condition) => (
              <li key={condition}>{condition}</li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
};
