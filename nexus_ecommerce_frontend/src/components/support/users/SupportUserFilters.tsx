import React from "react";
import { ArrowUpDown, Search, X } from "lucide-react";
import type { SupportUserQuery } from "../../../types/supportType";

type SupportUserFiltersProps = {
  query: SupportUserQuery;
  onChange: (patch: Partial<SupportUserQuery>) => void;
  onReset: () => void;
};

const selectClass =
  "rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 outline-none focus:border-sky-600";

export function SupportUserFilters({
  query,
  onChange,
  onReset,
}: SupportUserFiltersProps) {
  const hasFilters =
    Boolean(query.search) || query.status !== "ALL" || query.gender !== "ALL";

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={query.search}
            onChange={(event) => onChange({ search: event.target.value })}
            placeholder="Tìm theo tên, email hoặc số điện thoại…"
            aria-label="Tìm kiếm người dùng"
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-8 text-xs text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
          />
          {query.search && (
            <button
              type="button"
              onClick={() => onChange({ search: "" })}
              aria-label="Xóa từ khóa"
              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5">
            <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">
              Trạng thái:
            </span>
            <select
              value={query.status}
              onChange={(event) => onChange({ status: event.target.value })}
              className={selectClass}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="INACTIVE">Ngừng hoạt động</option>
              <option value="SUSPENDED">Đang tạm khóa</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5">
            <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">
              Giới tính:
            </span>
            <select
              value={query.gender}
              onChange={(event) => onChange({ gender: event.target.value })}
              className={selectClass}
            >
              <option value="ALL">Tất cả</option>
              <option value="MALE">Nam</option>
              <option value="FEMALE">Nữ</option>
              <option value="OTHER">Khác</option>
              <option value="UNSPECIFIED">Chưa xác định</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={`${query.sortBy}:${query.sortOrder}`}
              onChange={(event) => {
                const [sortBy, sortOrder] = event.target.value.split(":");
                onChange({
                  sortBy: sortBy as SupportUserQuery["sortBy"],
                  sortOrder: sortOrder as SupportUserQuery["sortOrder"],
                });
              }}
              aria-label="Sắp xếp danh sách"
              className={selectClass}
            >
              <option value="fullName:ASC">Tên A → Z</option>
              <option value="fullName:DESC">Tên Z → A</option>
              <option value="createdAt:DESC">Mới tham gia nhất</option>
              <option value="createdAt:ASC">Tham gia lâu nhất</option>
              <option value="email:ASC">Email A → Z</option>
              <option value="status:ASC">Theo trạng thái</option>
            </select>
          </label>

          {hasFilters && (
            <button
              type="button"
              onClick={onReset}
              className="px-2 py-1 text-xs font-semibold text-rose-600 hover:underline"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
