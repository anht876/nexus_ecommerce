/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from "react";
import * as categoryApi from "../api/categoryApi";
import {
  Category,
  CategoryQuery,
  CategoryStatsData,
  CreateCategoryInput,
  UpdateCategoryInput,
} from "../types/categoryType";
import { useToast } from "../components/ToastProvider";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";

export function useCategories() {
  const toast = useToast();

  const [categories, setCategories] = useState<Category[]>([]);
  const [stats, setStats] = useState<CategoryStatsData>({
    totalCategories: 0,
    activeCategories: 0,
    emptyCategories: 0,
    totalProductsLinked: 0,
  });

  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [totalPages, setTotalPages] = useState(1);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Bộ lọc phẳng: Tìm kiếm, Trạng thái sử dụng, Sắp xếp
  const [query, setQueryState] = useState<CategoryQuery>({
    search: "",
    status: "ALL",
    sortBy: "updatedAt",
    sortDir: "DESC",
  });

  // Tải 4 thẻ thống kê
  const fetchStats = useCallback(async () => {
    try {
      const statsData = await categoryApi.getCategoryStats();
      setStats(statsData);
    } catch (err: unknown) {
      console.error("Lỗi khi lấy thống kê:", err);
    }
  }, []);

  // Tải danh sách danh mục phẳng
  const fetchCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await categoryApi.listCategories({
        ...query,
        page,
        limit,
      });
      setCategories(res.data);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err: unknown) {
      const msg = getFriendlyErrorMessage(
        err,
        "Không thể tải danh sách danh mục. Vui lòng thử lại.",
      );
      setError(msg);
      toast.error(`Lỗi tải dữ liệu: ${msg}`);
    } finally {
      setLoading(false);
    }
  }, [query, page, limit, toast]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  // Cập nhật bộ lọc
  const updateQuery = useCallback((newQuery: Partial<CategoryQuery>) => {
    setQueryState((prev) => ({
      ...prev,
      ...newQuery,
    }));
    setPage(1);
  }, []);

  // Đặt lại toàn bộ bộ lọc
  const resetFilters = useCallback(() => {
    setQueryState({
      search: "",
      status: "ALL",
      sortBy: "updatedAt",
      sortDir: "DESC",
    });
    setPage(1);
  }, []);

  // Thêm danh mục
  const handleCreateCategory = async (input: CreateCategoryInput) => {
    setSubmitting(true);
    try {
      const created = await categoryApi.createCategory(input);
      toast.success("Đã tạo danh mục thành công.");
      await Promise.all([fetchCategories(), fetchStats()]);
      return created;
    } catch (err: unknown) {
      const msg = getFriendlyErrorMessage(
        err,
        "Không thể tạo danh mục. Vui lòng thử lại.",
      );
      toast.error(`Lỗi tạo mới: ${msg}`);
      throw err;
    } finally {
      setSubmitting(false);
    }
  };

  // Cập nhật danh mục
  const handleUpdateCategory = async (
    id: string,
    input: UpdateCategoryInput,
  ) => {
    setSubmitting(true);
    try {
      const updated = await categoryApi.updateCategory(id, input);
      toast.success("Đã cập nhật danh mục thành công.");
      await Promise.all([fetchCategories(), fetchStats()]);
      return updated;
    } catch (err: unknown) {
      const msg = getFriendlyErrorMessage(
        err,
        "Không thể cập nhật danh mục. Vui lòng thử lại.",
      );
      toast.error(`Lỗi cập nhật: ${msg}`);
      throw err;
    } finally {
      setSubmitting(false);
    }
  };

  // Xóa danh mục (kiểm tra ràng buộc)
  const handleDeleteCategory = async (id: string) => {
    setDeleting(true);
    try {
      await categoryApi.deleteCategory(id);
      toast.success("Đã xóa danh mục.");
      await Promise.all([fetchCategories(), fetchStats()]);
    } catch (err: unknown) {
      const msg = getFriendlyErrorMessage(
        err,
        "Không thể xóa danh mục. Vui lòng thử lại.",
      );
      toast.error(`Lỗi xóa: ${msg}`);
      throw err;
    } finally {
      setDeleting(false);
    }
  };

  return {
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
    refresh: fetchCategories,
    createCategory: handleCreateCategory,
    updateCategory: handleUpdateCategory,
    deleteCategory: handleDeleteCategory,
  };
}
