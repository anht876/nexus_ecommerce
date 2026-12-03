import { LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "../ui/button";
import { formatVnd } from "../../lib/format";
import type { AuctionDepositState } from "../../hooks/useAuctionDeposit";

interface Props {
  state: AuctionDepositState;
  available: boolean;
  isLoggedIn: boolean;
  onRequireLogin: () => void;
  onRequestDeposit: () => void;
}

export function AuctionDepositCard({
  state,
  available,
  isLoggedIn,
  onRequireLogin,
  onRequestDeposit,
}: Props) {
  if (!state.enabled) return null;
  const { deposit, balance, loading, error, held, mode } = state;

  return (
    <section
      className="rounded-xl border border-amber-200 bg-amber-50/70 p-5"
      aria-busy={loading}
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
          {held ? (
            <ShieldCheck className="size-5" />
          ) : (
            <LockKeyhole className="size-5" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              {held ? "Đã đặt cọc tham gia" : "Đặt cọc để tham gia"}
            </h2>
            <div className="flex items-center gap-1.5">
              {mode === "mock" && (
                <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500">
                  Dữ liệu minh họa
                </span>
              )}
              {held && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                  Đã xác nhận
                </span>
              )}
            </div>
          </div>
          <p className="mt-1 text-xs leading-5 text-slate-600">
            {held
              ? "Bạn có thể trả giá trong phiên đấu giá này."
              : "Hoàn tất đặt cọc trước khi gửi lượt trả giá."}
          </p>
        </div>
      </div>

      {state.notice && (
        <div
          className="mt-3 flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 text-xs text-slate-700"
          role="status"
        >
          <p>{state.notice}</p>
          <button
            type="button"
            onClick={state.dismissNotice}
            className="shrink-0 font-bold text-slate-500 hover:text-slate-800"
            aria-label="Đóng thông báo"
          >
            ✕
          </button>
        </div>
      )}

      {!isLoggedIn ? (
        <Button
          type="button"
          variant="outline"
          className="mt-4 w-full"
          onClick={onRequireLogin}
        >
          Đăng nhập để xem tiền cọc
        </Button>
      ) : loading && !deposit ? (
        <div className="mt-4 h-14 animate-pulse rounded-lg bg-white/80" />
      ) : error && !deposit ? (
        <div className="mt-4 space-y-2 text-xs text-rose-700" role="alert">
          <p>{error}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void state.reload()}
          >
            Thử lại
          </Button>
        </div>
      ) : deposit && deposit.requiredAmount <= 0 && !held ? (
        <p className="mt-4 text-xs text-amber-800" role="alert">
          Phiên này chưa được cấu hình tiền cọc nên chưa đặt cọc được.
        </p>
      ) : deposit ? (
        <>
          <dl className="mt-4 space-y-1.5 rounded-lg border border-amber-200 bg-white/80 px-3 py-2.5">
            <div className="flex items-end justify-between gap-4">
              <dt className="text-xs text-slate-500">Tiền đặt cọc</dt>
              <dd className="text-lg font-black text-slate-900">
                {formatVnd(deposit.requiredAmount)}
              </dd>
            </div>
            {!held && balance !== null && (
              <div className="flex items-center justify-between gap-4 text-xs">
                <dt className="text-slate-500">Số dư ví</dt>
                <dd className="font-semibold text-slate-700">
                  {formatVnd(balance)}
                </dd>
              </div>
            )}
          </dl>
          <p className="mt-3 text-[11px] leading-5 text-slate-500">
            Tiền cọc được hoàn lại theo điều kiện của phiên đấu giá.
          </p>
          {!held && (
            <Button
              type="button"
              className="mt-3 w-full rounded-lg bg-amber-600 text-sm font-bold text-white hover:bg-amber-700"
              disabled={!available}
              onClick={onRequestDeposit}
            >
              {available ? "Đặt cọc để tham gia" : "Chưa thể đặt cọc"}
            </Button>
          )}
        </>
      ) : null}
    </section>
  );
}
