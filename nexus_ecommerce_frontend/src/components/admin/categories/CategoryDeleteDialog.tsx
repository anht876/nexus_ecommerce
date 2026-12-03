/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { AlertTriangle, AlertCircle, X, Loader2 } from "lucide-react";
import { Category } from "../../../types/categoryType";

interface CategoryDeleteDialogProps {
  isOpen: boolean;
  category: Category | null;
  onClose: () => void;
  onConfirmDelete: (id: string) => Promise<unknown>;
  isDeleting?: boolean;
}

export const CategoryDeleteDialog: React.FC<CategoryDeleteDialogProps> = ({
  isOpen,
  category,
  onClose,
  onConfirmDelete,
  isDeleting = false,
}) => {
  if (!isOpen || !category) return null;

  const isBlocked = category.productCount > 0;

  const handleConfirm = async () => {
    if (isBlocked) return;
    try {
      await onConfirmDelete(category.id);
      onClose();
    } catch (err) {
      console.error("Lỗi khi xóa danh mục:", err);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-dialog-title"
    >
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden transform transition-all">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                isBlocked
                  ? "bg-amber-100 text-amber-700"
                  : "bg-rose-100 text-rose-700"
              }`}
            >
              {isBlocked ? (
                <AlertCircle className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2
                id="delete-dialog-title"
                className="text-base font-bold text-slate-900 leading-tight"
              >
                {isBlocked ? "Không thể xóa danh mục" : "Xác nhận xóa danh mục"}
              </h2>
              <span className="text-xs text-slate-500 font-medium truncate block max-w-[240px]">
                {category.name}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Đóng hộp thoại"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dialog Body */}
        <div className="p-5 space-y-4 text-sm text-slate-600">
          {/* TRƯỜNG HỢP 1: BỊ CHẶN VÌ CÓ SẢN PHẨM */}
          {isBlocked ? (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
              <div className="flex items-start gap-2.5 text-xs font-semibold text-amber-800">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>Ràng buộc sản phẩm liên kết:</span>
              </div>
              <p className="text-xs text-amber-900 leading-relaxed">
                Không thể xóa danh mục này vì đang được sử dụng bởi{" "}
                <strong>{category.productCount} sản phẩm</strong>. Hãy chuyển
                sản phẩm sang danh mục khác trước.
              </p>
            </div>
          ) : (
            /* TRƯỜNG HỢP 2: ĐỦ ĐIỀU KIỆN XÓA (0 SẢN PHẨM) */
            <div className="space-y-3">
              <p className="text-slate-800 font-medium">
                Bạn có chắc muốn xóa danh mục này không?
              </p>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span>Tên danh mục:</span>
                  <span className="font-semibold text-slate-800">
                    {category.name}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Số sản phẩm:</span>
                  <span className="font-mono text-slate-800">0 sản phẩm</span>
                </div>
              </div>
              <p className="text-xs text-slate-500">
                Danh mục sẽ không còn hiển thị trong danh sách lựa chọn.
              </p>
            </div>
          )}
        </div>

        {/* Dialog Actions */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
          >
            {isBlocked ? "Đã hiểu & Đóng" : "Hủy"}
          </button>

          {!isBlocked && (
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isDeleting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs transition-colors disabled:opacity-60"
            >
              {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Xóa danh mục
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
