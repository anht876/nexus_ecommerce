import React, { useEffect, useMemo, useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { getProductById, type Product } from "../api/productApi";
import { listAuctions } from "../api/auctionApi";
import { Button } from "../components/ui/button";
import { BuyerAuctionCard } from "../components/auction/BuyerAuctionCard";
import type { Auction, AuctionStatus } from "../types/auctionType";

type Props = {
  onBack: () => void;
  onOpenAuction: (id: string) => void;
};

type StatusFilter = "ALL" | "ACTIVE" | "SCHEDULED" | "ENDED" | "SETTLED";
type SortOption = "NEWEST" | "ENDING_SOON" | "PRICE_ASC" | "PRICE_DESC";

const productFallback = (auction: Auction): Product => ({
  id: auction.productId,
  name: `Sản phẩm ${auction.productId.slice(0, 8)}`,
  category: "",
  brand: "",
  seller: "",
  sellerId: auction.sellerId,
  price: auction.startingPrice,
  rating: 0,
  reviewCount: 0,
  stock: null,
  images: [],
  description: "",
  variants: [],
  sku: auction.skuId ?? "",
  tag: "",
});

export const AuctionsView: React.FC<Props> = ({ onBack, onOpenAuction }) => {
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [products, setProducts] = useState<Record<string, Product>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [sort, setSort] = useState<SortOption>("NEWEST");
  const [now, setNow] = useState(() => Date.now());

  const load = () => {
    setLoading(true);
    setError("");
    listAuctions({ limit: 100 })
      .then((result) => {
        const customerAuctions = result.data.filter(
          (auction) => auction.status !== "CANCELLED",
        );
        setAuctions(customerAuctions);
        return Promise.all(
          customerAuctions.map((auction) =>
            getProductById(auction.productId)
              .then((product) => [auction.productId, product] as const)
              .catch(
                () => [auction.productId, productFallback(auction)] as const,
              ),
          ),
        );
      })
      .then((entries) => setProducts(Object.fromEntries(entries)))
      .catch(() => setError("Không thể tải danh sách phiên đấu giá."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const visible = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("vi");
    return auctions
      .filter((auction) => status === "ALL" || auction.status === status)
      .filter((auction) => {
        const product = products[auction.productId];
        return (
          !query ||
          product?.name.toLocaleLowerCase("vi").includes(query) ||
          auction.sellerId.toLocaleLowerCase("vi").includes(query)
        );
      })
      .sort((left, right) => {
        if (sort === "ENDING_SOON") {
          return Date.parse(left.endAt) - Date.parse(right.endAt);
        }
        if (sort === "PRICE_ASC") {
          return left.startingPrice - right.startingPrice;
        }
        if (sort === "PRICE_DESC") {
          return right.startingPrice - left.startingPrice;
        }
        return Date.parse(right.startAt) - Date.parse(left.startAt);
      });
  }, [auctions, products, search, sort, status]);

  const stats = useMemo(
    () => ({
      active: auctions.filter((item) => item.status === "ACTIVE").length,
      scheduled: auctions.filter((item) => item.status === "SCHEDULED").length,
      ended: auctions.filter((item) =>
        ["ENDED", "SETTLED"].includes(item.status),
      ).length,
    }),
    [auctions],
  );

  const resetFilters = () => {
    setSearch("");
    setStatus("ALL");
    setSort("NEWEST");
  };

  return (
    <main className="min-h-screen bg-page px-4 py-8 md:px-8">
      <div className="mx-auto max-w-7xl space-y-7">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="text-sm font-semibold text-primary hover:underline"
          >
            Trang chủ / Đấu giá
          </button>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">
                NEXUS MARKETPLACE
              </p>
              <h1 className="mt-2 text-3xl font-black text-heading md:text-4xl">
                Phiên đấu giá
              </h1>
              <p className="mt-2 text-sm text-text-secondary">
                Khám phá sản phẩm đang được đấu giá và đưa ra mức giá của bạn.
              </p>
            </div>
            <Button variant="outline" onClick={load} disabled={loading}>
              Làm mới
            </Button>
          </div>
        </div>

        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Đang diễn ra", stats.active, "ACTIVE"],
            ["Sắp diễn ra", stats.scheduled, "SCHEDULED"],
            ["Đã kết thúc", stats.ended, "ENDED"],
            ["Tổng số phiên", auctions.length, "ALL"],
          ].map(([label, value, key]) => (
            <button
              key={String(key)}
              type="button"
              onClick={() => setStatus(key as StatusFilter)}
              className={`rounded-2xl border bg-white p-4 text-left transition hover:border-primary ${status === key ? "border-primary ring-2 ring-primary/10" : "border-border"}`}
            >
              <p className="text-xs font-semibold text-text-secondary">
                {label}
              </p>
              <p className="mt-2 text-2xl font-black text-heading">{value}</p>
            </button>
          ))}
        </section>

        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <div className="grid gap-3 lg:grid-cols-[1fr_190px_190px_auto]">
            <label className="relative block">
              <span className="sr-only">Tìm kiếm phiên đấu giá</span>
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm theo tên sản phẩm hoặc seller"
                className="h-10 w-full rounded-lg border border-border pl-9 pr-3 text-sm outline-none focus:border-primary"
              />
            </label>
            <label className="flex items-center gap-2">
              <SlidersHorizontal className="size-4 text-muted" />
              <select
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as StatusFilter)
                }
                className="h-10 min-w-0 flex-1 rounded-lg border border-border px-3 text-sm"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="ACTIVE">Đang diễn ra</option>
                <option value="SCHEDULED">Sắp diễn ra</option>
                <option value="ENDED">Đã kết thúc</option>
                <option value="SETTLED">Đã hoàn tất</option>
              </select>
            </label>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortOption)}
              className="h-10 rounded-lg border border-border px-3 text-sm"
            >
              <option value="NEWEST">Mới nhất</option>
              <option value="ENDING_SOON">Sắp kết thúc</option>
              <option value="PRICE_ASC">Giá thấp nhất</option>
              <option value="PRICE_DESC">Giá cao nhất</option>
            </select>
            <Button variant="outline" onClick={resetFilters}>
              Xóa lọc
            </Button>
          </div>
        </section>

        {loading && (
          <div className="grid grid-cols-2 gap-2 sm:gap-5 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-96 animate-pulse rounded-2xl bg-slate-100"
              />
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-10 text-center text-sm text-red-700">
            {error}
          </div>
        )}

        {!loading && !error && visible.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border bg-white p-12 text-center">
            <p className="font-semibold text-heading">
              Không tìm thấy phiên đấu giá phù hợp.
            </p>
            <p className="mt-2 text-sm text-text-secondary">
              Hãy thử thay đổi bộ lọc hoặc từ khóa tìm kiếm.
            </p>
          </div>
        )}

        {!loading && !error && visible.length > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:gap-5 xl:grid-cols-3">
            {visible.map((auction) => (
              <BuyerAuctionCard
                key={auction.id}
                auction={auction}
                product={products[auction.productId]}
                now={now}
                onOpen={onOpenAuction}
              />
            ))}
          </div>
        )}
      </div>
    </main>
  );
};
