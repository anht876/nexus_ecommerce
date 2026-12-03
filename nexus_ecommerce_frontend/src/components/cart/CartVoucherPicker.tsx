import React, { useState } from "react";
import { ChevronDown, TicketPercent, X } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { cn } from "../../lib/utils";
import { formatVnd } from "../../lib/format";
import { describeIneligible } from "../../commerce/voucherEstimate";
import { CartVoucherOption } from "./CartVoucherOption";
import type { Voucher, VoucherEstimate } from "../../types/commerceType";

export interface RankedVoucher {
  voucher: Voucher;
  estimate: VoucherEstimate;
}

interface CartVoucherPickerProps {
  ranked: RankedVoucher[];
  loading: boolean;
  errorMessage: string;
  selectedCode: string;
  /** null khi mã đã chọn không có trong danh sách công khai (mã nhập tay). */
  selectedEstimate: VoucherEstimate | null;
  shopNames: Record<string, string>;
  onSelect: (code: string) => void;
  onClear: () => void;
  onReload: () => void;
}

export const CartVoucherPicker: React.FC<CartVoucherPickerProps> = ({
  ranked,
  loading,
  errorMessage,
  selectedCode,
  selectedEstimate,
  shopNames,
  onSelect,
  onClear,
  onReload,
}) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const eligibleCount = ranked.filter((item) => item.estimate.eligible).length;

  const applyDraft = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    onSelect(draft);
    setDraft("");
  };

  return (
    <section
      className="rounded-2xl border border-border bg-white p-5 shadow-xs space-y-3"
      aria-label="Mã giảm giá"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-heading">
          <TicketPercent className="size-5 text-primary" />
          Mã giảm giá
        </h2>
        <button
          type="button"
          className="flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open
            ? "Thu gọn"
            : `Chọn mã${eligibleCount ? ` (${eligibleCount})` : ""}`}
          <ChevronDown
            className={cn("size-4 transition-transform", open && "rotate-180")}
          />
        </button>
      </div>

      {selectedCode && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-primary/30 bg-info-surface px-3 py-2">
          <div className="min-w-0 text-xs">
            <p className="font-mono font-bold text-primary">{selectedCode}</p>
            <p
              className={cn(
                "mt-0.5",
                selectedEstimate && !selectedEstimate.eligible
                  ? "text-warning-text"
                  : "text-text-secondary",
              )}
            >
              {!selectedEstimate
                ? "Mã sẽ được kiểm tra ở bước thanh toán."
                : selectedEstimate.eligible
                  ? `Giảm ước tính ${formatVnd(selectedEstimate.discount)}`
                  : describeIneligible(selectedEstimate)}
            </p>
          </div>
          <button
            type="button"
            className="rounded p-1 text-muted hover:text-heading"
            aria-label={`Bỏ chọn mã ${selectedCode}`}
            onClick={onClear}
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      <form className="flex gap-2" onSubmit={applyDraft}>
        <Input
          value={draft}
          onChange={(event) => setDraft(event.target.value.toUpperCase())}
          placeholder="Nhập mã giảm giá"
          aria-label="Nhập mã giảm giá"
          className="font-mono"
        />
        <Button type="submit" variant="outline" disabled={!draft.trim()}>
          Áp dụng
        </Button>
      </form>

      {open && (
        <div className="space-y-2">
          {loading && (
            <p className="text-xs text-muted" aria-busy="true">
              Đang tải mã giảm giá...
            </p>
          )}
          {!loading && errorMessage && (
            <div
              className="flex items-center justify-between gap-2 text-xs text-danger"
              role="alert"
            >
              {errorMessage}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onReload}
              >
                Thử lại
              </Button>
            </div>
          )}
          {!loading && !errorMessage && ranked.length === 0 && (
            <p className="text-xs text-muted">Hiện chưa có mã giảm giá nào.</p>
          )}
          {!loading && !errorMessage && ranked.length > 0 && (
            <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {ranked.map(({ voucher, estimate }) => (
                <CartVoucherOption
                  key={voucher.id}
                  voucher={voucher}
                  estimate={estimate}
                  shopLabel={
                    voucher.shopId ? shopNames[voucher.shopId] : undefined
                  }
                  selected={voucher.code.toUpperCase() === selectedCode}
                  onSelect={(code) => {
                    onSelect(code);
                    setOpen(false);
                  }}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};
