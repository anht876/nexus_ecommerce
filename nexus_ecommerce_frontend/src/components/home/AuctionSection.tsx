type Auction = {
  id: string;
  cat: string;
  name: string;
  price: string;
  bids: string;
  countdown: string;
  image: string;
};

export function AuctionSection({
  auctions,
  onOpenAuctions,
  onOpenAuction,
}: {
  auctions: Auction[];
  onOpenAuctions?: () => void;
  onOpenAuction?: (id: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-bold text-muted uppercase">
            MỖI PHIÊN, MỘT CƠ HỘI
          </span>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-extrabold text-heading">
              Đấu giá đang diễn ra
            </h2>
            <button
              type="button"
              onClick={onOpenAuctions}
              className="text-xs font-bold text-primary hover:underline"
            >
              Xem tất cả →
            </button>
          </div>
          <p className="text-xs text-muted">
            Khám phá vật phẩm có câu chuyện riêng. Chọn phiên phù hợp với bạn.
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-5 md:grid-cols-3">
        {auctions.map((auction) => (
          <div
            key={auction.id}
            className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
          >
            <div>
              <button
                type="button"
                onClick={() => onOpenAuction?.(auction.id)}
                className="aspect-[4/3] bg-slate-100 relative overflow-hidden w-full text-left"
              >
                {auction.image ? (
                  <img
                    src={auction.image}
                    alt={auction.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted">
                    Chưa có hình ảnh
                  </div>
                )}
                <span className="absolute top-2.5 left-2.5 px-2 py-0.5 bg-emerald-600 text-white text-[9px] font-bold rounded uppercase">
                  ● ĐANG DIỄN RA
                </span>
              </button>
              <div className="min-w-0 space-y-1.5 p-3 sm:p-4">
                <div className="break-words text-[11px] text-muted">
                  {auction.cat}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAuction?.(auction.id)}
                  className="line-clamp-2 break-words text-left text-sm font-bold text-heading hover:text-primary"
                >
                  {auction.name}
                </button>
                <div className="grid min-w-0 grid-cols-1 gap-1 pt-1 sm:grid-cols-2 sm:items-end">
                  <div className="min-w-0">
                    <span className="block text-[10px] text-slate-400">
                      Giá hiện tại
                    </span>
                    <span className="break-words font-extrabold text-base text-heading">
                      {auction.price}
                    </span>
                  </div>
                  <span className="break-words text-[11px] text-muted sm:text-right">
                    {auction.bids}
                  </span>
                </div>
                <div className="mt-2 grid min-w-0 grid-cols-1 gap-1 rounded-xl bg-indigo-50/70 p-2 text-xs sm:grid-cols-2 sm:items-center">
                  <span className="text-[10px] text-text-secondary">
                    Thời gian còn lại:
                  </span>
                  <span className="break-words font-mono font-bold text-primary sm:text-right">
                    {auction.countdown}
                  </span>
                </div>
              </div>
            </div>
            <div className="p-4 pt-0">
              <button
                type="button"
                onClick={() => onOpenAuction?.(auction.id)}
                className="w-full py-2 bg-indigo-50 hover:bg-indigo-100 text-primary text-xs font-bold rounded-xl transition-colors"
              >
                Xem phiên đấu giá ↗
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="text-center text-[11px] text-slate-400">
        ℹ Xem tình trạng vật phẩm, bước giá và điều kiện của từng phiên trước
        khi tham gia đấu giá.
      </div>
    </div>
  );
}
