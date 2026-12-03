import { useEffect, useState } from "react";
import { CreditCard, Wallet } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { formatVnd } from "../../lib/format";
import type { AuctionDepositState } from "../../hooks/useAuctionDeposit";

interface Props {
  open: boolean;
  state: AuctionDepositState;
  onDeposited: () => void;
  onCancel: () => void;
}

export function AuctionDepositDialog({
  open,
  state,
  onDeposited,
  onCancel,
}: Props) {
  const required = state.deposit?.requiredAmount ?? 0;
  const balance = state.balance ?? 0;
  const shortfall = Math.max(0, required - balance);
  // BE trả `deposit_amount` rỗng cho các phiên tạo trước migration tiền cọc, và
  // sẽ từ chối bằng 503 AUCTION_DEPOSIT_NOT_CONFIGURED. Chặn ngay ở đây thay vì
  // hiện "0 đ" rồi báo lỗi sau khi người dùng bấm xác nhận.
  const notConfigured = Boolean(state.deposit) && required <= 0;
  const [topUpAmount, setTopUpAmount] = useState(String(shortfall));
  const numericTopUp = Number(topUpAmount);
  const validTopUp =
    Number.isSafeInteger(numericTopUp) && numericTopUp >= shortfall;

  useEffect(() => {
    if (open) setTopUpAmount(String(shortfall));
  }, [open, shortfall]);

  const submit = async () => {
    if (shortfall > 0) {
      await state.topUp(numericTopUp);
      return;
    }
    if (await state.placeDeposit()) onDeposited();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => !value && !state.busy && onCancel()}
    >
      <DialogContent className="max-w-md rounded-2xl border-slate-200 bg-white p-0 text-slate-900">
        <DialogHeader className="border-b border-slate-200 px-5 pb-4 pt-5 text-left">
          <DialogTitle className="text-xl font-bold">
            Đặt cọc tham gia
          </DialogTitle>
          <DialogDescription className="text-xs leading-5 text-slate-500">
            Kiểm tra số dư và nạp thêm tiền nếu chưa đủ tiền đặt cọc.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-5 py-5">
          <dl className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">Tiền đặt cọc</dt>
              <dd className="font-bold text-slate-900">
                {formatVnd(required)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-slate-500">
                <Wallet className="size-4" /> Số dư hiện tại
              </dt>
              <dd className="font-bold text-slate-900">{formatVnd(balance)}</dd>
            </div>
          </dl>

          {shortfall > 0 ? (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-amber-800">Cần nạp thêm</span>
                <strong className="text-amber-900">
                  {formatVnd(shortfall)}
                </strong>
              </div>
              <label className="block text-xs font-bold text-slate-700">
                Số tiền nạp
                <Input
                  inputMode="numeric"
                  value={topUpAmount}
                  onChange={(event) =>
                    setTopUpAmount(event.target.value.replace(/\D/g, ""))
                  }
                  className="mt-1.5 border-amber-300 bg-white"
                  aria-invalid={!validTopUp}
                />
              </label>
              {!validTopUp && (
                <p className="text-[11px] text-rose-700">
                  Số tiền nạp tối thiểu {formatVnd(shortfall)}.
                </p>
              )}
              <div className="flex items-start gap-2 text-[11px] leading-5 text-slate-500">
                <CreditCard className="mt-0.5 size-4 shrink-0 text-primary" />
                {state.mode === "live"
                  ? "Bạn sẽ được chuyển đến cổng thanh toán. Số dư được cập nhật sau khi giao dịch thành công."
                  : "Số dư minh họa được cộng ngay, không phát sinh giao dịch thật."}
              </div>
            </div>
          ) : notConfigured ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              Phiên đấu giá này hiện chưa thể nhận tiền đặt cọc. Vui lòng thử
              lại sau hoặc chọn phiên đấu giá khác.
            </p>
          ) : (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              Số dư đủ để đặt cọc. Tiền cọc sẽ được giữ trong ví cho đến khi
              phiên kết thúc.
            </p>
          )}

          {state.error && (
            <p className="text-xs text-rose-700" role="alert">
              {state.error}
            </p>
          )}
        </div>

        <DialogFooter className="border-t border-slate-200 px-5 py-4">
          <Button
            type="button"
            variant="outline"
            disabled={state.busy}
            onClick={onCancel}
          >
            Hủy
          </Button>
          <Button
            type="button"
            disabled={
              state.busy ||
              notConfigured ||
              (shortfall > 0 && !validTopUp) ||
              !state.deposit
            }
            onClick={() => void submit()}
          >
            {state.busy
              ? "Đang xử lý..."
              : shortfall > 0
                ? `Nạp ${formatVnd(numericTopUp || 0)}`
                : "Xác nhận đặt cọc"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
