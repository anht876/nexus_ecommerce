/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { formatNumber } from "../../../lib/format";
import { Eye, Pencil, Trash2, FolderX, Plus } from "lucide-react";
import { Category } from "../../../types/categoryType";
import { formatVietnameseDateTime } from "../../../utils/categoryUtils";

interface CategoryTableProps {
  categories: Category[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  loading: boolean;
  onPageChange: (newPage: number) => void;
  onLimitChange: (newLimit: number) => void;
  onViewDetail: (category: Category) => void;
  onEdit: (category: Category) => void;
  onDelete: (category: Category) => void;
  onAddNew: () => void;
  isFiltered?: boolean;
}

export const CategoryTable: React.FC<CategoryTableProps> = ({
  categories,
  total,
  page,
  limit,
  totalPages,
  loading,
  onPageChange,
  onLimitChange,
  onViewDetail,
  onEdit,
  onDelete,
  onAddNew,
  isFiltered,
}) => {
  // Loading skeleton
  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="h-4 w-36 bg-slate-200 rounded animate-pulse" />
          <div className="h-4 w-28 bg-slate-200 rounded animate-pulse" />
        </div>
        <div className="divide-y divide-slate-100">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="p-4 flex items-center justify-between gap-4 animate-pulse"
            >
              <div className="h-4 w-40 bg-slate-200 rounded" />
              <div className="h-4 w-28 bg-slate-200 rounded hidden md:block" />
              <div className="h-4 w-16 bg-slate-200 rounded" />
              <div className="h-4 w-12 bg-slate-200 rounded hidden sm:block" />
              <div className="h-4 w-24 bg-slate-200 rounded hidden lg:block" />
              <div className="h-4 w-20 bg-slate-200 rounded" />
              <div className="h-4 w-16 bg-slate-200 rounded" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Empty state khi không có kết quả
  if (categories.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center shadow-xs">
        <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-4">
          <FolderX className="w-6 h-6" />
        </div>
        <h3 className="text-base font-semibold text-slate-900 mb-1">
          {isFiltered
            ? "Chưa có danh mục phù hợp"
            : "Hệ thống chưa có danh mục nào"}
        </h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto mb-6">
          {isFiltered
            ? "Hãy thử thay đổi từ khóa hoặc bộ lọc."
            : "Hãy bắt đầu tạo danh mục sản phẩm đầu tiên cho sàn Nexus."}
        </p>
        <button
          type="button"
          onClick={onAddNew}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs transition-colors"
        >
          <Plus className="w-4 h-4" />
          {isFiltered ? "Thêm danh mục mới" : "Thêm danh mục đầu tiên"}
        </button>
      </div>
    );
  }

  const startEntry = (page - 1) * limit + 1;
  const endEntry = Math.min(page * limit, total);

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
      {/* Bảng danh mục phẳng */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm border-collapse min-w-[700px]">
          <thead>
            <tr className="bg-slate-50/80 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
              <th className="py-3.5 px-4">Tên danh mục</th>
              <th className="py-3.5 px-4 text-right">Sản phẩm</th>
              <th className="py-3.5 px-4 hidden lg:table-cell">Cập nhật</th>
              <th className="py-3.5 px-4 text-center">Trạng thái</th>
              <th className="py-3.5 px-4 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700">
            {categories.map((cat) => (
              <tr
                key={cat.id}
                className="hover:bg-slate-50/70 transition-colors group"
              >
                {/* 1. Tên danh mục */}
                <td className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => onViewDetail(cat)}
                    className="font-semibold text-slate-900 hover:text-indigo-600 text-left transition-colors"
                    title={`Xem chi tiết danh mục ${cat.name}`}
                  >
                    {cat.name}
                  </button>
                </td>

                {/* 2. Số sản phẩm */}
                <td className="py-3.5 px-4 text-right font-mono tabular-nums text-sm">
                  {cat.productCount > 0 ? (
                    <span className="font-semibold text-slate-900">
                      {formatNumber(cat.productCount)}
                    </span>
                  ) : (
                    <span className="text-slate-400">0</span>
                  )}
                </td>

                {/* 4. Ngày cập nhật */}
                <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap font-mono tabular-nums hidden lg:table-cell">
                  {formatVietnameseDateTime(cat.updatedAt)}
                </td>

                {/* 6. Trạng thái */}
                <td className="py-3.5 px-4 text-center whitespace-nowrap">
                  {cat.productCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded border border-emerald-200/60">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                      Đang sử dụng
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-1 rounded border border-slate-200/60">
                      <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                      Chưa có sản phẩm
                    </span>
                  )}
                </td>

                {/* 7. Thao tác */}
                <td className="py-3.5 px-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    {/* Xem chi tiết */}
                    <button
                      type="button"
                      onClick={() => onViewDetail(cat)}
                      className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded-md transition-colors"
                      title="Xem chi tiết danh mục"
                      aria-label={`Xem chi tiết ${cat.name}`}
                    >
                      <Eye className="w-4 h-4" />
                    </button>

                    {/* Chỉnh sửa */}
                    <button
                      type="button"
                      onClick={() => onEdit(cat)}
                      className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-slate-100 rounded-md transition-colors"
                      title="Chỉnh sửa danh mục"
                      aria-label={`Chỉnh sửa ${cat.name}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    {/* Xóa */}
                    <button
                      type="button"
                      onClick={() => onDelete(cat)}
                      className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-slate-100 rounded-md transition-colors"
                      title="Xóa danh mục"
                      aria-label={`Xóa ${cat.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="p-4 border-t border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-4">
        {/* Kết quả & Số dòng mỗi trang */}
        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span>
            Hiển thị{" "}
            <strong className="font-semibold text-slate-900 font-mono">
              {startEntry}
            </strong>
            –
            <strong className="font-semibold text-slate-900 font-mono">
              {endEntry}
            </strong>{" "}
            trong tổng số{" "}
            <strong className="font-semibold text-slate-900 font-mono">
              {formatNumber(total)}
            </strong>{" "}
            danh mục
          </span>

          <div className="flex items-center gap-1.5 pl-3 border-l border-slate-200">
            <span>Dòng mỗi trang:</span>
            <select
              value={limit}
              onChange={(e) => onLimitChange(Number(e.target.value))}
              aria-label="Chọn số dòng mỗi trang"
              className="px-2 py-1 bg-white border border-slate-200 rounded text-xs text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

        {/* Nút phân trang */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
          >
            Trang trước
          </button>

          <span className="px-3 py-1 text-xs font-mono text-slate-600">
            Trang {page} / {totalPages || 1}
          </span>

          <button
            type="button"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= totalPages}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
          >
            Trang sau
          </button>
        </div>
      </div>
    </div>
  );
};
