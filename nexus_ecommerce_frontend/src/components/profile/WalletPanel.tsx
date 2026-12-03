import { useState } from "react";
import { Lock, RefreshCw, Wallet } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { formatVnd } from "../../lib/format";
import { useWallet } from "../../hooks/useWallet";

const QUICK_AMOUNTS = [100_000, 200_000, 500_000, 1_000_000];
const MIN_TOP_UP = 10_000;

export function WalletPanel() {
  const wallet = useWallet();
  const [amount, setAmount] = useState("");
  const numeric = Number(amount);
  const validAmount = Number.isSafeInteger(numeric) && numeric >= MIN_TOP_UP;

  const available = Number(wallet.balance?.availableBalance ?? 0);
  const held = Number(wallet.balance?.heldBalance ?? 0);

  return (
    <section className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-heading">Ví của tôi</h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Số dư dùng để đặt cọc đấu giá. Tiền chỉ vào ví sau khi cổng thanh
            toán xác nhận giao dịch.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={wallet.reload}
          disabled={wallet.loading}
          aria-label="Tải lại số dư"
        >
          <RefreshCw className={wallet.loading ? "animate-spin" : undefined} />
          Tải lại
        </Button>
      </header>

      {wallet.loading && !wallet.balance ? (
        <div
          className="h-28 animate-pulse rounded-2xl bg-surface"
          aria-busy="true"
          aria-label="Đang tải số dư"
        />
      ) : (
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-primary/30 bg-info-surface p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary">
              <Wallet className="size-4 text-primary" /> Số dư khả dụng
            </dt>
            <dd
              className="mt-1 text-2xl font-black text-primary"
              data-testid="wallet-available"
            >
              {formatVnd(available)}
            </dd>
          </div>
          <div className="rounded-2xl border border-border bg-white p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary">
              <Lock className="size-4 text-muted" /> Đang tạm giữ
            </dt>
            <dd className="mt-1 text-2xl font-black text-heading">
              {formatVnd(held)}
            </dd>
            <p className="mt-1 text-[11px] text-muted">
              Tiền cọc của các phiên đấu giá đang diễn ra.
            </p>
          </div>
        </dl>
      )}

      <div className="space-y-3 rounded-2xl border border-border bg-white p-4">
        <h3 className="text-sm font-bold text-heading">Nạp tiền vào ví</h3>
        <div className="flex flex-wrap gap-2">
          {QUICK_AMOUNTS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setAmount(String(value))}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                numeric === value
                  ? "border-primary bg-info-surface text-primary"
                  : "border-border text-text-secondary hover:border-primary/50"
              }`}
            >
              {formatVnd(value)}
            </button>
          ))}
        </div>
        <label className="block text-xs font-bold text-text-secondary">
          Số tiền (VND)
          <Input
            inputMode="numeric"
            value={amount}
            onChange={(event) =>
              setAmount(event.target.value.replace(/\D/g, "").slice(0, 12))
            }
            placeholder="100000"
            className="mt-1.5"
            aria-invalid={amount.length > 0 && !validAmount}
          />
        </label>
        {amount.length > 0 && !validAmount && (
          <p className="text-[11px] text-danger">
            Số tiền nạp tối thiểu {formatVnd(MIN_TOP_UP)}.
          </p>
        )}
        {wallet.error && (
          <p className="text-[11px] text-danger" role="alert">
            {wallet.error}
          </p>
        )}
        <Button
          type="button"
          className="w-full"
          disabled={!validAmount || wallet.busy}
          onClick={() => void wallet.topUp(numeric)}
        >
          {wallet.busy ? "Đang tạo giao dịch..." : "Nạp tiền trực tuyến"}
        </Button>
        <p className="text-[11px] leading-5 text-muted">
          Bạn sẽ được chuyển sang cổng thanh toán. Số dư cập nhật sau khi giao
          dịch được xác nhận, có thể chậm vài giây.
        </p>
      </div>
    </section>
  );
}
