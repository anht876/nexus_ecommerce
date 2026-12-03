import React from "react";
import { X } from "lucide-react";
import { Button } from "../ui/button";
import { money } from "../../data/demoMarketplace";

interface BidConfirmationDialogProps {
  open: boolean;
  auctionName: string;
  bidAmount: number;
  onConfirm: () => void;
  onClose: () => void;
}

export const BidConfirmationDialog: React.FC<BidConfirmationDialogProps> = ({
  open,
  auctionName,
  bidAmount,
  onConfirm,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bid-confirm-title"
        className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-primary">
              Xác nhận thao tác
            </p>
            <h2
              id="bid-confirm-title"
              className="mt-1 text-xl font-black text-heading"
            >
              Xác nhận trả giá?
            </h2>
          </div>
          <Button
            onClick={onClose}
            variant="ghost"
            size="icon"
            aria-label="Đóng"
          >
            <X size={18} />
          </Button>
        </div>
        <p className="mt-4 text-sm text-text-secondary">
          Bạn đang trả giá cho <b>{auctionName}</b>.
        </p>
        <div className="my-4 rounded-2xl bg-indigo-50 p-4">
          <p className="text-xs text-primary">Mức giá xác nhận</p>
          <p className="mt-1 text-2xl font-black text-heading">
            {money(bidAmount)}
          </p>
        </div>
        <p className="text-xs leading-5 text-muted">
          Kiểm tra lại mức giá trước khi xác nhận. Lượt trả giá sẽ được ghi nhận
          cho phiên hiện tại.
        </p>
        <div className="mt-5 flex gap-3">
          <Button onClick={onClose} variant="outline" className="flex-1">
            Hủy
          </Button>
          <Button onClick={onConfirm} className="flex-1">
            Xác nhận trả giá
          </Button>
        </div>
      </div>
    </div>
  );
};
