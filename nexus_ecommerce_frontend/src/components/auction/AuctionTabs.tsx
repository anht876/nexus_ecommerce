import React from "react";
import { Clock3 } from "lucide-react";
import type { AuctionBid, AuctionTab } from "../../types/commerceType";
import type { Auction } from "../../types/auctionType";

interface AuctionTabsProps {
  tab: AuctionTab;
  setTab: (tab: AuctionTab) => void;
  auction: Auction;
  bids: AuctionBid[];
  money: (amount: number) => string;
  onOpenReputation: (sellerName: string) => void;
}

export const AuctionTabs: React.FC<AuctionTabsProps> = ({ bids, money }) => {
  return (
    <section className="rounded-3xl border border-border bg-white p-5 md:p-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-bold text-heading">
          <Clock3 className="size-4" /> Lịch sử trả giá
        </h2>
        <span className="text-xs text-muted">{bids.length} lượt gần nhất</span>
      </div>
      {bids.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-text-secondary">
          Chưa có lượt trả giá nào.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(120px,auto)_minmax(150px,auto)] gap-4 bg-slate-50 px-4 py-3 text-xs font-semibold text-text-secondary">
            <span>Người trả giá</span>
            <span className="text-right">Mức giá</span>
            <span className="text-right">Thời gian</span>
          </div>
          <div className="divide-y divide-border">
            {bids.map((bid, index) => (
              <div
                key={`${bid.name}-${bid.at}-${index}`}
                data-bidder={bid.name}
                className={`grid grid-cols-[minmax(0,1fr)_minmax(120px,auto)_minmax(150px,auto)] items-center gap-4 px-4 py-3 text-sm ${index === 0 ? "bg-emerald-50/70" : "bg-white"}`}
              >
                <span className="min-w-0 truncate text-heading">
                  {bid.name}
                  {index === 0 && (
                    <span className="ml-2 text-xs font-semibold text-emerald-700">
                      · Cao nhất
                    </span>
                  )}
                </span>
                <span className="whitespace-nowrap text-right font-mono font-bold text-heading">
                  {money(bid.amount)}
                </span>
                <span className="whitespace-nowrap text-right text-text-secondary">
                  {bid.at}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
