/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { Plus, RefreshCw, AlertTriangle } from "lucide-react";
import { CategoryStats } from "../components/admin/categories/CategoryStats";
import { CategoryFilters } from "../components/admin/categories/CategoryFilters";
import { CategoryTable } from "../components/admin/categories/CategoryTable";
import { CategoryFormDialog } from "../components/admin/categories/CategoryFormDialog";
import { CategoryDetailDrawer } from "../components/admin/categories/CategoryDetailDrawer";
import { CategoryDeleteDialog } from "../components/admin/categories/CategoryDeleteDialog";
import { useCategories } from "../hooks/useCategories";
import { Category } from "../types/categoryType";

export const AdminCategoriesView: React.FC = () => {
  const {
    categories,
    stats,
    total,
    page,
    limit,
    totalPages,
    loading,
    submitting,
    deleting,
    error,
    query,
    setPage,
    setLimit,
    updateQuery,
    resetFilters,
    refresh,
    createCategory,
    updateCategory,
    deleteCategory,
  } = useCategories();

  // State quản lý các Dialog / Drawer
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [formMode, setFormMode] = useState<"create" | "edit">("create");
  const [selectedCategoryForEdit, setSelectedCategoryForEdit] =
    useState<Category | null>(null);

  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false);
  const [selectedCategoryForDetail, setSelectedCategoryForDetail] =
    useState<Category | null>(null);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedCategoryForDelete, setSelectedCategoryForDelete] =
    useState<Category | null>(null);

  // Mở modal tạo mới
  const handleOpenCreate = () => {
    setFormMode("create");
    setSelectedCategoryForEdit(null);
    setFormModalOpen(true);
  };

  // Mở modal chỉnh sửa
  const handleOpenEdit = (cat: Category) => {
    setFormMode("edit");
    setSelectedCategoryForEdit(cat);
    setFormModalOpen(true);
  };

  // Mở drawer xem chi tiết
  const handleOpenDetail = (cat: Category) => {
    setSelectedCategoryForDetail(cat);
    setDetailDrawerOpen(true);
  };

  // Mở dialog xóa
  const handleOpenDelete = (cat: Category) => {
    setSelectedCategoryForDelete(cat);
    setDeleteDialogOpen(true);
  };

  const isFiltered = Boolean(
    query.search ||
    (query.status && query.status !== "ALL") ||
    (query.sortBy &&
      !(query.sortBy === "updatedAt" && query.sortDir === "DESC")),
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      {/* Top Navbar */}
      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* 1. Header trang */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Quản lý danh mục
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Quản lý danh mục sản phẩm dùng chung cho toàn sàn.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Thêm danh mục</span>
            </button>
          </div>
        </div>

        {/* Error State Banner */}
        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between gap-3 text-sm text-rose-800">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={refresh}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-300 hover:bg-rose-100 rounded-lg transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Thử lại
            </button>
          </div>
        )}

        {/* 2. Summary cards */}
        <section aria-labelledby="summary-heading">
          <h2 id="summary-heading" className="sr-only">
            Thống kê danh mục
          </h2>
          <CategoryStats stats={stats} loading={loading} />
        </section>

        {/* 3. Thanh tìm kiếm và bộ lọc */}
        <section aria-labelledby="filters-heading">
          <h2 id="filters-heading" className="sr-only">
            Tìm kiếm và bộ lọc
          </h2>
          <CategoryFilters
            query={query}
            onUpdateQuery={updateQuery}
            onResetFilters={resetFilters}
          />
        </section>

        {/* 4. Bảng danh mục phẳng & Pagination */}
        <section aria-labelledby="table-heading">
          <h2 id="table-heading" className="sr-only">
            Danh sách danh mục sản phẩm
          </h2>
          <CategoryTable
            categories={categories}
            total={total}
            page={page}
            limit={limit}
            totalPages={totalPages}
            loading={loading}
            onPageChange={setPage}
            onLimitChange={setLimit}
            onViewDetail={handleOpenDetail}
            onEdit={handleOpenEdit}
            onDelete={handleOpenDelete}
            onAddNew={handleOpenCreate}
            isFiltered={isFiltered}
          />
        </section>
      </main>

      {/* Form Modal (Create & Edit) */}
      <CategoryFormDialog
        isOpen={formModalOpen}
        mode={formMode}
        initialData={selectedCategoryForEdit}
        onClose={() => setFormModalOpen(false)}
        onSubmitCreate={createCategory}
        onSubmitUpdate={updateCategory}
        isSubmitting={submitting}
      />

      {/* Detail Drawer (View) */}
      <CategoryDetailDrawer
        isOpen={detailDrawerOpen}
        category={selectedCategoryForDetail}
        onClose={() => setDetailDrawerOpen(false)}
        onEdit={handleOpenEdit}
        onDelete={handleOpenDelete}
      />

      {/* Delete Confirmation Dialog */}
      <CategoryDeleteDialog
        isOpen={deleteDialogOpen}
        category={selectedCategoryForDelete}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirmDelete={deleteCategory}
        isDeleting={deleting}
      />
    </div>
  );
};
