import { Search, X } from "lucide-react";
import { Input } from "../ui/input";
import type { SellerProductStatus } from "../../types/sellerProductType";

type SellerProductFiltersProps = {
  search: string;
  status: SellerProductStatus | "";
  onSearchChange: (value: string) => void;
  onStatusChange: (value: SellerProductStatus | "") => void;
};

const tabs: Array<{ id: SellerProductStatus | ""; label: string }> = [
  { id: "", label: "Tất cả" },
  { id: "DRAFT", label: "Bản nháp" },
  { id: "ACTIVE", label: "Đang bán" },
  { id: "INACTIVE", label: "Tạm ngưng" },
  { id: "ARCHIVED", label: "Đã lưu trữ" },
];

export function SellerProductFilters({
  search,
  status,
  onSearchChange,
  onStatusChange,
}: SellerProductFiltersProps) {
  return (
    <div className="mb-4 min-w-0 space-y-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Tìm kiếm theo tên sản phẩm..."
            className="h-9 rounded-xl border-slate-200 bg-slate-50/80 pl-9 pr-9 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:ring-emerald-500/30"
          />
          {search && (
            <button
              type="button"
              aria-label="Xóa tìm kiếm"
              onClick={() => onSearchChange("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="-mx-1 flex min-w-0 items-center gap-1 overflow-x-auto px-1 pb-1 text-xs sm:pb-0">
          {tabs.map((tab) => (
            <button
              key={tab.id || "ALL"}
              type="button"
              onClick={() => onStatusChange(tab.id)}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 font-medium transition-colors ${
                status === tab.id
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
