import React, { useEffect, useState } from "react";
import { X, AlertCircle, Loader2 } from "lucide-react";
import {
  Category,
  CreateCategoryInput,
  UpdateCategoryInput,
} from "../../../types/categoryType";
import { getApiErrorMessage } from "../../../utils/apiErrorHelpers";

interface CategoryFormDialogProps {
  isOpen: boolean;
  mode: "create" | "edit";
  initialData?: Category | null;
  onClose: () => void;
  onSubmitCreate: (data: CreateCategoryInput) => Promise<unknown>;
  onSubmitUpdate: (id: string, data: UpdateCategoryInput) => Promise<unknown>;
  isSubmitting?: boolean;
}

export const CategoryFormDialog: React.FC<CategoryFormDialogProps> = ({
  isOpen,
  mode,
  initialData,
  onClose,
  onSubmitCreate,
  onSubmitUpdate,
  isSubmitting = false,
}) => {
  const isEdit = mode === "edit";

  // Form states
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState<number>(0);

  // Field validation errors
  const [errors, setErrors] = useState<{
    name?: string;
    sortOrder?: string;
    form?: string;
  }>({});

  // Reset form khi modal mở hoặc thay đổi mode/initialData
  useEffect(() => {
    if (!isOpen) return;

    setErrors({});
    if (isEdit && initialData) {
      setName(initialData.name);
      setDescription(initialData.description || "");
      setSortOrder(initialData.sortOrder || 0);
    } else {
      setName("");
      setDescription("");
      setSortOrder(0);
    }
  }, [isOpen, isEdit, initialData]);

  if (!isOpen) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    if (errors.name) {
      setErrors((prev) => ({ ...prev, name: undefined }));
    }
  };

  // Kiểm tra tính hợp lệ trước khi submit
  const validateForm = (): boolean => {
    const newErrors: typeof errors = {};
    const trimmedName = name.trim();

    if (!trimmedName) {
      newErrors.name =
        "Tên danh mục là bắt buộc và không được chỉ chứa khoảng trắng.";
    } else if (trimmedName.length > 200) {
      newErrors.name = "Tên danh mục tối đa 200 ký tự.";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    const trimmedName = name.trim();
    try {
      if (isEdit && initialData) {
        await onSubmitUpdate(initialData.id, {
          name: trimmedName,
          description: description.trim() || null,
          sortOrder: Number(sortOrder) || 0,
        });
      } else {
        await onSubmitCreate({
          name: trimmedName,
          description: description.trim() || null,
          sortOrder: Number(sortOrder) || 0,
        });
      }
      onClose();
    } catch (err: unknown) {
      const msg = getApiErrorMessage(
        err,
        "Chưa thể lưu danh mục. Vui lòng thử lại sau.",
      );
      setErrors((prev) => ({ ...prev, form: msg }));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialog-title"
    >
      <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border border-slate-200 overflow-hidden transform transition-all">
        {/* Header */}
        <div className="px-6 py-4.5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 id="dialog-title" className="text-lg font-bold text-slate-900">
              {isEdit ? "Chỉnh sửa danh mục" : "Thêm danh mục"}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isEdit
                ? "Cập nhật thông tin chi tiết danh mục sản phẩm."
                : "Tạo mới danh mục sản phẩm dùng chung cho toàn sàn."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Đóng biểu mẫu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errors.form && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-2.5 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errors.form}</span>
            </div>
          )}

          {/* 1. Tên danh mục */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="category-name"
                className="text-xs font-semibold text-slate-800"
              >
                Tên danh mục <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] text-slate-400 font-mono">
                {name.length}/200
              </span>
            </div>
            <input
              id="category-name"
              type="text"
              maxLength={200}
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Ví dụ: Điện thoại, Thời trang nam..."
              className={`w-full px-3.5 py-2 text-sm bg-white border rounded-lg text-slate-900 focus:outline-none focus:ring-2 ${
                errors.name
                  ? "border-rose-300 focus:ring-rose-400"
                  : "border-slate-300 focus:ring-indigo-500"
              }`}
              autoFocus
            />
            {errors.name && (
              <p className="mt-1 text-xs text-rose-600 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {errors.name}
              </p>
            )}
          </div>

          {/* 3. Mô tả */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="category-desc"
                className="text-xs font-semibold text-slate-800"
              >
                Mô tả danh mục
              </label>
              <span className="text-[11px] text-slate-400 font-mono">
                {description.length}/500
              </span>
            </div>
            <textarea
              id="category-desc"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Nhập mô tả ngắn gọn về sản phẩm thuộc danh mục này..."
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs transition-colors disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isEdit ? "Lưu thay đổi" : "Tạo danh mục"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
