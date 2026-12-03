import { CalendarClock, Clock3, Gavel, Info } from "lucide-react";
import { useState } from "react";
import { AuctionDepositCard } from "./AuctionDepositCard";
import type { AuctionDepositState } from "../../hooks/useAuctionDeposit";
import { Button } from "../ui/button";
import {
  formatNumber,
  formatNumericInput,
  normalizeNumericInput,
} from "../../lib/format";
import type { Auction, AuctionStatus } from "../../types/auctionType";

const statusLabels: Record<AuctionStatus, string> = {
  DRAFT: "Bản nháp",
  SCHEDULED: "Sắp diễn ra",
  ACTIVE: "Đang diễn ra",
  ENDED: "Đã kết thúc",
  CANCELLED: "Đã hủy",
  SETTLED: "Đã hoàn tất",
};

type Props = {
  auction: Auction;
  bidCount: number;
  now: number;
  minimumBid: number;
  bidAmount: string;
  validBid: boolean;
  canBid: boolean;
  isLoggedIn: boolean;
  deposit: AuctionDepositState;
  onRequireLogin: () => void;
  onRequestDeposit: () => void;
  onBidAmountChange: (value: string) => void;
  onRequestBid: () => void;
};

const money = (value: number) => `${formatNumber(value)} đ`;

function countdown(auction: Auction, now: number) {
  const target =
    auction.status === "SCHEDULED" ? auction.startAt : auction.endAt;
  const seconds = Math.max(0, Math.floor((Date.parse(target) - now) / 1000));
  return [
    Math.floor(seconds / 86400),
    Math.floor((seconds % 86400) / 3600),
    Math.floor((seconds % 3600) / 60),
    seconds % 60,
  ].map((value) => String(value).padStart(2, "0"));
}

const dateTime = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

export function AuctionLivePanel({
  auction,
  bidCount,
  now,
  minimumBid,
  bidAmount,
  validBid,
  canBid,
  isLoggedIn,
  deposit,
  onRequireLogin,
  onRequestDeposit,
  onBidAmountChange,
  onRequestBid,
}: Props) {
  const [showBidInput, setShowBidInput] = useState(false);
  const [days, hours, minutes, seconds] = countdown(auction, now);
  const active = auction.status === "ACTIVE";
  const needsDeposit = deposit.blocksBidding;

  return (
    <section className="space-y-5">
      <span className="inline-flex items-center gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
        <span className="size-2 rounded-full bg-emerald-500" />
        {active ? "Đang diễn ra" : statusLabels[auction.status]}
      </span>

      <AuctionDepositCard
        state={deposit}
        available={active}
        isLoggedIn={isLoggedIn}
        onRequireLogin={onRequireLogin}
        onRequestDeposit={onRequestDeposit}
      />

      <div className="rounded-lg bg-zinc-950 p-4 text-white shadow-sm">
        <p className="flex items-center gap-2 text-xs text-zinc-300">
          <Clock3 className="size-4" /> Thời gian còn lại
        </p>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {[
            [days, "Ngày"],
            [hours, "Giờ"],
            [minutes, "Phút"],
            [seconds, "Giây"],
          ].map(([value, label]) => (
            <div
              key={String(label)}
              className="rounded-md border border-zinc-800 bg-zinc-900 p-2 text-center"
            >
              <p className="font-mono text-xl font-black tracking-tight">
                {value}
              </p>
              <p className="mt-1 text-[11px] text-zinc-400">{label}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm leading-6 text-emerald-800">
        <Info className="mt-0.5 size-4 shrink-0" />
        <span>
          {active
            ? "Phiên đang diễn ra. Hãy đưa ra mức giá phù hợp để có cơ hội chiến thắng."
            : "Phiên đấu giá hiện không nhận lượt trả giá."}
        </span>
      </div>

      <div className="rounded-xl border border-border bg-white p-5">
        <div className="flex items-end justify-between gap-3 border-b border-border pb-4">
          <p className="text-sm text-text-secondary">Giá hiện tại</p>
          <p className="text-3xl font-black text-heading">
            {money(auction.currentHighestBid)}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-4 border-b border-border py-4 text-sm">
          <div>
            <p className="text-text-secondary">Giá khởi điểm</p>
            <p className="mt-1 font-semibold text-heading">
              {money(auction.startingPrice)}
            </p>
          </div>
          <div>
            <p className="text-text-secondary">Bước giá</p>
            <p className="mt-1 font-semibold text-heading">
              {money(auction.bidIncrement)}
            </p>
          </div>
          <div>
            <p className="text-text-secondary">Số lượt trả giá</p>
            <p className="mt-1 font-semibold text-heading">
              {formatNumber(bidCount)} lượt
            </p>
          </div>
          <div>
            <p className="text-text-secondary">Giá trả tối thiểu kế tiếp</p>
            <p className="mt-1 font-semibold text-primary">
              {money(minimumBid)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap justify-between gap-2 py-4 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="size-4" /> Bắt đầu:{" "}
            {dateTime(auction.startAt)}
          </span>
          <span>Kết thúc: {dateTime(auction.endAt)}</span>
        </div>

        {showBidInput && canBid && (
          <div className="space-y-2 border-t border-border pt-4">
            <label className="block text-sm font-semibold text-heading">
              Mức giá của bạn
              <input
                inputMode="decimal"
                value={formatNumericInput(bidAmount)}
                onChange={(event) =>
                  onBidAmountChange(normalizeNumericInput(event.target.value))
                }
                className="mt-2 h-11 w-full rounded-lg border border-border px-3 text-base outline-none focus:border-primary"
              />
            </label>
            <p
              className={`text-xs ${validBid ? "text-emerald-700" : "text-rose-600"}`}
            >
              {validBid
                ? `Giá hợp lệ · tối thiểu ${money(minimumBid)}`
                : `Giá trả phải từ ${money(minimumBid)} trở lên.`}
            </p>
          </div>
        )}

        <Button
          className="mt-2 w-full rounded-xl bg-primary py-3 text-base"
          disabled={!canBid}
          onClick={() => {
            if (!isLoggedIn) {
              onRequireLogin();
              return;
            }
            if (needsDeposit) {
              onRequestDeposit();
              return;
            }
            if (!showBidInput) {
              setShowBidInput(true);
              return;
            }
            onRequestBid();
          }}
        >
          <Gavel />
          {canBid && !needsDeposit
            ? "Trả giá ngay"
            : canBid
              ? "Đặt cọc để trả giá"
              : "Phiên không nhận trả giá"}
        </Button>
      </div>
    </section>
  );
}
