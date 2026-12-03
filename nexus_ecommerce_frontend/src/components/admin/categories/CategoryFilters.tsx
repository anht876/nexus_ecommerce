/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from "react";
import { Search, X, RotateCcw } from "lucide-react";
import { CategoryQuery } from "../../../types/categoryType";

interface CategoryFiltersProps {
  query: CategoryQuery;
  onUpdateQuery: (newQuery: Partial<CategoryQuery>) => void;
  onResetFilters: () => void;
}

export const CategoryFilters: React.FC<CategoryFiltersProps> = ({
  query,
  onUpdateQuery,
  onResetFilters,
}) => {
  // Đếm số lượng bộ lọc đang kích hoạt
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (query.search) count++;
    if (query.status && query.status !== "ALL") count++;
    if (
      query.sortBy &&
      !(query.sortBy === "updatedAt" && query.sortDir === "DESC")
    ) {
      count++;
    }
    return count;
  }, [query]);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3.5">
      <div className="grid min-w-0 grid-cols-1 items-center gap-3 md:grid-cols-12">
        {/* Ô tìm kiếm theo tên danh mục */}
        <div className="relative min-w-0 md:col-span-4">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" />
          </div>
          <input
            type="text"
            value={query.search || ""}
            onChange={(e) => onUpdateQuery({ search: e.target.value })}
            placeholder="Tìm theo tên danh mục..."
            className="w-full pl-9 pr-9 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all text-slate-900 placeholder:text-slate-400"
          />
          {query.search && (
            <button
              type="button"
              onClick={() => onUpdateQuery({ search: "" })}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600"
              aria-label="Xóa từ khóa tìm kiếm"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 2. Trạng thái sử dụng (chiếm 3 cột trên desktop) */}
        <div className="min-w-0 md:col-span-3">
          <select
            value={query.status || "ALL"}
            onChange={(e) =>
              onUpdateQuery({
                status: e.target.value as "ALL" | "ACTIVE" | "EMPTY",
              })
            }
            aria-label="Lọc theo trạng thái sử dụng"
            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="ACTIVE">Đang có sản phẩm</option>
            <option value="EMPTY">Chưa có sản phẩm</option>
          </select>
        </div>

        {/* 3. Sắp xếp (chiếm 3 cột trên desktop) */}
        <div className="min-w-0 md:col-span-3">
          <select
            value={`${query.sortBy || "updatedAt"}_${query.sortDir || "DESC"}`}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "name_ASC") {
                onUpdateQuery({ sortBy: "name", sortDir: "ASC" });
              } else if (val === "name_DESC") {
                onUpdateQuery({ sortBy: "name", sortDir: "DESC" });
              } else if (val === "updatedAt_DESC") {
                onUpdateQuery({ sortBy: "updatedAt", sortDir: "DESC" });
              } else if (val === "updatedAt_ASC") {
                onUpdateQuery({ sortBy: "updatedAt", sortDir: "ASC" });
              }
            }}
            aria-label="Sắp xếp danh mục"
            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="updatedAt_DESC">Mới cập nhật nhất</option>
            <option value="updatedAt_ASC">Cũ cập nhật nhất</option>
            <option value="name_ASC">Tên A-Z</option>
            <option value="name_DESC">Tên Z-A</option>
          </select>
        </div>

        {/* 4. Nút Xóa bộ lọc (chiếm 1 cột trên desktop) */}
        <div className="flex justify-end md:col-span-2">
          <button
            type="button"
            onClick={onResetFilters}
            disabled={activeFilterCount === 0}
            className={`w-full md:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeFilterCount > 0
                ? "text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200"
                : "text-slate-400 bg-slate-50 cursor-not-allowed border border-slate-200/60"
            }`}
            title="Đặt lại các tiêu chí tìm kiếm và sắp xếp"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Xóa bộ lọc</span>
          </button>
        </div>
      </div>
    </div>
  );
};
