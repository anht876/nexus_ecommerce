import { formatNumber } from "../../lib/format";
import type { Auction, AuctionStatusFilter } from "../../types/auctionType";

type Props = {
  auctions: Auction[];
  activeFilter: AuctionStatusFilter;
  onSelectFilter: (filter: AuctionStatusFilter) => void;
};

export function SellerAuctionSummaryStrip({
  auctions,
  activeFilter,
  onSelectFilter,
}: Props) {
  const cards: Array<{
    label: string;
    value: number;
    filter: AuctionStatusFilter;
    color: string;
  }> = [
    {
      label: "Tổng số phiên",
      value: auctions.length,
      filter: "ALL",
      color: "text-slate-900",
    },
    {
      label: "Đang diễn ra",
      value: auctions.filter((item) => item.status === "ACTIVE").length,
      filter: "ACTIVE",
      color: "text-blue-700",
    },
    {
      label: "Đã lên lịch",
      value: auctions.filter((item) => item.status === "SCHEDULED").length,
      filter: "SCHEDULED",
      color: "text-amber-700",
    },
    {
      label: "Bản nháp",
      value: auctions.filter((item) => item.status === "DRAFT").length,
      filter: "DRAFT",
      color: "text-slate-700",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {cards.map((card) => (
        <button
          key={card.filter}
          type="button"
          onClick={() => onSelectFilter(card.filter)}
          className={`rounded-xl border bg-white px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
            activeFilter === card.filter
              ? "border-emerald-500 bg-emerald-50/40"
              : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <p className="text-xs font-medium text-slate-500">{card.label}</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums ${card.color}`}
          >
            {formatNumber(card.value)}
          </p>
        </button>
      ))}
    </div>
  );
}
