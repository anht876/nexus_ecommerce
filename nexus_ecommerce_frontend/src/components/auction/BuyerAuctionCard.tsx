import { Clock3, Gavel } from "lucide-react";
import { Button } from "../ui/button";
import { formatNumber } from "../../lib/format";
import type { Product } from "../../api/productApi";
import type { Auction, AuctionStatus } from "../../types/auctionType";

type Props = {
  auction: Auction;
  product?: Product;
  now: number;
  onOpen: (id: string) => void;
};

const labels: Record<AuctionStatus, string> = {
  DRAFT: "Bản nháp",
  SCHEDULED: "Sắp diễn ra",
  ACTIVE: "Đang diễn ra",
  ENDED: "Đã kết thúc",
  CANCELLED: "Đã hủy",
  SETTLED: "Đã hoàn tất",
};

const styles: Record<AuctionStatus, string> = {
  DRAFT: "bg-slate-100 text-slate-600",
  SCHEDULED: "bg-blue-50 text-blue-700",
  ACTIVE: "bg-emerald-50 text-emerald-700",
  ENDED: "bg-slate-100 text-slate-600",
  CANCELLED: "bg-red-50 text-red-700",
  SETTLED: "bg-violet-50 text-violet-700",
};

const money = (value: number) => `${formatNumber(value)} đ`;

const dateTime = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));

function remaining(auction: Auction, now: number) {
  const target =
    auction.status === "SCHEDULED" ? auction.startAt : auction.endAt;
  const seconds = Math.max(0, Math.floor((Date.parse(target) - now) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days > 0
    ? `${days} ngày ${hours} giờ`
    : `${String(hours).padStart(2, "0")} giờ ${String(minutes).padStart(2, "0")} phút`;
}

export function BuyerAuctionCard({ auction, product, now, onOpen }: Props) {
  const price = auction.currentHighestBid || auction.startingPrice;
  const title = product?.name || `Sản phẩm ${auction.productId.slice(0, 8)}`;

  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="relative aspect-[4/3] bg-slate-100">
        {product?.images[0] ? (
          <img
            src={product.images[0]}
            alt={title}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted">
            Chưa có ảnh sản phẩm
          </div>
        )}
        <span
          className={`absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-bold ${styles[auction.status]}`}
        >
          {labels[auction.status]}
        </span>
      </div>
      <div className="min-w-0 space-y-4 p-3 sm:p-5">
        <div className="min-w-0">
          <h2 className="line-clamp-2 min-h-12 break-words font-bold text-heading">
            {title}
          </h2>
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-2 sm:gap-3">
          <div className="min-w-0">
            <p className="text-xs text-text-secondary">Giá hiện tại</p>
            <p className="mt-1 break-words font-black text-primary">
              {money(price)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-text-secondary">Bước giá</p>
            <p className="mt-1 break-words font-bold text-heading">
              {money(auction.bidIncrement)}
            </p>
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2 border-t border-border pt-3 text-xs text-text-secondary sm:grid-cols-2">
          <span className="inline-flex min-w-0 items-start gap-1">
            <Clock3 className="mt-0.5 size-4 shrink-0" />
            <span className="break-words">{remaining(auction, now)}</span>
          </span>
          <span className="break-words sm:text-right">
            {dateTime(
              auction.status === "SCHEDULED" ? auction.startAt : auction.endAt,
            )}
          </span>
        </div>
        <Button
          className="h-auto min-h-10 w-full whitespace-normal px-2 py-2 text-center text-xs leading-tight sm:px-4 sm:text-sm"
          onClick={() => onOpen(auction.id)}
        >
          <Gavel />
          {auction.status === "ACTIVE"
            ? "Vào phiên đấu giá"
            : "Xem chi tiết phiên"}
        </Button>
      </div>
    </article>
  );
}
