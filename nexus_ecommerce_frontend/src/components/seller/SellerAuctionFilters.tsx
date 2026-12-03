import { ArrowUpDown, Search, X } from "lucide-react";
import type {
  AuctionSortOption,
  AuctionStatusFilter,
} from "../../types/auctionType";

type Props = {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  statusFilter: AuctionStatusFilter;
  onStatusChange: (value: AuctionStatusFilter) => void;
  sortOption: AuctionSortOption;
  onSortChange: (value: AuctionSortOption) => void;
};

const statuses: Array<{ value: AuctionStatusFilter; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "DRAFT", label: "Bản nháp" },
  { value: "SCHEDULED", label: "Đã lên lịch" },
  { value: "ACTIVE", label: "Đang diễn ra" },
  { value: "ENDED", label: "Đã kết thúc" },
  { value: "CANCELLED", label: "Đã hủy" },
  { value: "SETTLED", label: "Đã quyết toán" },
];

export function SellerAuctionFilters({
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusChange,
  sortOption,
  onSortChange,
}: Props) {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Tìm kiếm phiên đấu giá</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Tìm theo mã sản phẩm hoặc SKU"
            className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-9 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Xóa tìm kiếm"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <ArrowUpDown className="h-4 w-4 text-slate-400" />
          <span className="sr-only">Sắp xếp</span>
          <select
            value={sortOption}
            onChange={(event) =>
              onSortChange(event.target.value as AuctionSortOption)
            }
            className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-500"
          >
            <option value="NEWEST">Mới nhất</option>
            <option value="START_SOONEST">Bắt đầu sớm nhất</option>
            <option value="END_SOONEST">Kết thúc sớm nhất</option>
          </select>
        </label>
      </div>
      <div
        className="flex gap-2 overflow-x-auto"
        role="tablist"
        aria-label="Lọc trạng thái"
      >
        {statuses.map((status) => (
          <button
            key={status.value}
            type="button"
            role="tab"
            aria-selected={statusFilter === status.value}
            onClick={() => onStatusChange(status.value)}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              statusFilter === status.value
                ? "bg-emerald-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {status.label}
          </button>
        ))}
      </div>
    </div>
  );
}
