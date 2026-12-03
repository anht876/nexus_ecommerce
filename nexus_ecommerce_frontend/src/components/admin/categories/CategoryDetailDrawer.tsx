/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { X, Pencil, Trash2, Layers, AlertCircle } from "lucide-react";
import { Category } from "../../../types/categoryType";
import { formatNumber } from "../../../lib/format";
import { formatVietnameseDateTime } from "../../../utils/categoryUtils";

interface CategoryDetailDrawerProps {
  isOpen: boolean;
  category: Category | null;
  onClose: () => void;
  onEdit: (category: Category) => void;
  onDelete: (category: Category) => void;
}

export const CategoryDetailDrawer: React.FC<CategoryDetailDrawerProps> = ({
  isOpen,
  category,
  onClose,
  onEdit,
  onDelete,
}) => {
  if (!isOpen || !category) return null;

  const canDelete = category.productCount === 0;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-title"
    >
      <div className="w-full max-w-md max-h-[90vh] bg-white rounded-2xl shadow-2xl flex flex-col border border-slate-200 overflow-hidden transform transition-all duration-200 ease-in-out">
        {/* Drawer Header */}
        <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="detail-title"
                className="text-base font-bold text-slate-900 truncate max-w-xs"
              >
                {category.name}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            aria-label="Đóng ngăn chi tiết"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Quick Metric */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500 mb-0.5">
                Số sản phẩm liên kết
              </div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {formatNumber(category.productCount)}
              </div>
            </div>
            <div>
              {category.productCount > 0 ? (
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
            </div>
          </div>

          {/* Detailed Info List */}
          <div className="space-y-3.5 text-sm">
            <div className="flex items-center justify-between py-2 border-b border-slate-100">
              <span className="text-slate-500 text-xs font-medium">
                Trạng thái
              </span>
              <span>
                {category.productCount > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-200/60">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                    Đang sử dụng
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded border border-slate-200/60">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                    Chưa có sản phẩm
                  </span>
                )}
              </span>
            </div>

            <div className="flex items-center justify-between py-2 border-b border-slate-100">
              <span className="text-slate-500 text-xs font-medium">
                Thời gian tạo
              </span>
              <span className="text-slate-600 font-mono text-xs tabular-nums">
                {formatVietnameseDateTime(category.createdAt)}
              </span>
            </div>

            <div className="flex items-center justify-between py-2 border-b border-slate-100">
              <span className="text-slate-500 text-xs font-medium">
                Cập nhật lần cuối
              </span>
              <span className="text-slate-600 font-mono text-xs tabular-nums">
                {formatVietnameseDateTime(category.updatedAt)}
              </span>
            </div>

            {/* Mô tả */}
            <div className="pt-2">
              <span className="block text-slate-500 text-xs font-medium mb-1">
                Mô tả danh mục
              </span>
              <p className="text-xs text-slate-700 bg-slate-50 p-3.5 rounded-xl border border-slate-200 leading-relaxed whitespace-pre-wrap">
                {category.description || "Chưa có mô tả cho danh mục này."}
              </p>
            </div>
          </div>

          {/* Ràng buộc xóa */}
          {!canDelete && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-800">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold block mb-0.5">
                  Không thể xóa danh mục:
                </strong>
                <span>
                  Danh mục đang liên kết với{" "}
                  {formatNumber(category.productCount)} sản phẩm.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Drawer Footer Actions */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
          >
            Đóng
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onDelete(category)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors ${
                canDelete
                  ? "text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200"
                  : "text-slate-400 bg-slate-100 cursor-not-allowed"
              }`}
              title={
                canDelete
                  ? "Xóa danh mục này"
                  : "Không thể xóa vì đang có sản phẩm liên kết"
              }
            >
              <Trash2 className="w-3.5 h-3.5" />
              Xóa
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(category);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors shadow-xs"
            >
              <Pencil className="w-3.5 h-3.5" />
              Chỉnh sửa
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
