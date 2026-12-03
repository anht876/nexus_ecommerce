/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { INITIAL_MOCK_CATEGORIES } from "../data/mockCategories";
import {
  Category,
  CategoryQuery,
  CategoryStatsData,
  CreateCategoryInput,
  PaginatedCategoryResult,
  UpdateCategoryInput,
} from "../types/categoryType";
import { isValidSlug, slugifyVietnamese } from "../utils/categoryUtils";

let memoryCategories: Category[] = JSON.parse(
  JSON.stringify(INITIAL_MOCK_CATEGORIES),
);

const simulateNetworkLatency = (ms = 350) =>
  new Promise((resolve) => setTimeout(resolve, ms));
export const mockCategoryApi = {
  async listCategories(
    params: CategoryQuery = {},
  ): Promise<PaginatedCategoryResult> {
    await simulateNetworkLatency(350);

    // Chỉ lấy các danh mục chưa bị xóa mềm
    let filtered = memoryCategories.filter((c) => !c.isDeleted);

    // 1. Tìm kiếm theo tên hoặc slug
    if (params.search && params.search.trim()) {
      const keyword = params.search.toLowerCase().trim();
      filtered = filtered.filter(
        (cat) =>
          cat.name.toLowerCase().includes(keyword) ||
          cat.slug.toLowerCase().includes(keyword),
      );
    }

    // 2. Lọc theo trạng thái sử dụng
    if (params.status && params.status !== "ALL") {
      if (params.status === "ACTIVE") {
        filtered = filtered.filter((cat) => cat.productCount > 0);
      } else if (params.status === "EMPTY") {
        filtered = filtered.filter((cat) => cat.productCount === 0);
      }
    }

    // 3. Sắp xếp kết quả
    const sortBy = params.sortBy || "updatedAt";
    const sortDir = params.sortDir || (sortBy === "updatedAt" ? "DESC" : "ASC");
    const dirMultiplier = sortDir === "DESC" ? -1 : 1;

    filtered.sort((a, b) => {
      if (sortBy === "name") {
        return a.name.localeCompare(b.name, "vi") * dirMultiplier;
      }
      if (sortBy === "sortOrder") {
        return (a.sortOrder - b.sortOrder) * dirMultiplier;
      }
      if (sortBy === "updatedAt") {
        return (
          (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) *
          dirMultiplier
        );
      }
      if (sortBy === "createdAt") {
        return (
          (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) *
          dirMultiplier
        );
      }
      return 0;
    });

    // 4. Phân trang
    const page = Math.max(1, params.page || 1);
    const limit = Math.max(1, params.limit || 10);
    const total = filtered.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const paginatedData = filtered.slice(startIndex, startIndex + limit);

    return {
      data: paginatedData,
      total,
      page,
      limit,
      totalPages,
    };
  },

  async getCategory(id: string): Promise<Category> {
    await simulateNetworkLatency(200);

    const found = memoryCategories.find((c) => c.id === id && !c.isDeleted);
    if (!found) {
      throw new Error(`Không tìm thấy danh mục với mã [${id}].`);
    }

    return found;
  },

  async createCategory(input: CreateCategoryInput): Promise<Category> {
    await simulateNetworkLatency(400);

    const trimmedName = input.name ? input.name.trim() : "";
    if (!trimmedName) {
      throw new Error(
        "Tên danh mục là bắt buộc và không được chỉ chứa khoảng trắng.",
      );
    }
    if (trimmedName.length > 200) {
      throw new Error("Tên danh mục không được vượt quá 200 ký tự.");
    }

    // Xử lý slug
    const finalSlug =
      input.slug && input.slug.trim()
        ? slugifyVietnamese(input.slug.trim())
        : slugifyVietnamese(trimmedName);

    if (!finalSlug || !isValidSlug(finalSlug)) {
      throw new Error(
        "Định dạng đường dẫn không hợp lệ. Chỉ chấp nhận chữ thường, số và dấu gạch ngang.",
      );
    }

    // Kiểm tra trùng slug với các danh mục chưa bị xóa
    const isDuplicateSlug = memoryCategories.some(
      (c) => !c.isDeleted && c.slug.toLowerCase() === finalSlug.toLowerCase(),
    );
    if (isDuplicateSlug) {
      throw new Error(
        `Đường dẫn "${finalSlug}" đã tồn tại trên sàn. Vui lòng chọn đường dẫn khác.`,
      );
    }

    const now = new Date().toISOString();
    const newCategory: Category = {
      id: `cat-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      name: trimmedName,
      slug: finalSlug,
      description: input.description?.trim() || null,
      parentId: null,
      depth: 0,
      sortOrder: Number(input.sortOrder) >= 0 ? Number(input.sortOrder) : 0,
      productCount: 0,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    memoryCategories.push(newCategory);
    return newCategory;
  },

  async updateCategory(
    id: string,
    input: UpdateCategoryInput,
  ): Promise<Category> {
    await simulateNetworkLatency(400);

    const existingIndex = memoryCategories.findIndex(
      (c) => c.id === id && !c.isDeleted,
    );
    if (existingIndex === -1) {
      throw new Error("Danh mục không tồn tại hoặc đã bị xóa.");
    }

    const current = memoryCategories[existingIndex];

    // Validate tên
    let updatedName = current.name;
    if (input.name !== undefined) {
      const trimmed = input.name.trim();
      if (!trimmed) {
        throw new Error("Tên danh mục không được để trống.");
      }
      if (trimmed.length > 200) {
        throw new Error("Tên danh mục không được vượt quá 200 ký tự.");
      }
      updatedName = trimmed;
    }

    // Validate slug
    let updatedSlug = current.slug;
    if (input.slug !== undefined) {
      const finalSlug = slugifyVietnamese(input.slug.trim());
      if (!finalSlug || !isValidSlug(finalSlug)) {
        throw new Error(
          "Định dạng đường dẫn không hợp lệ. Chỉ chấp nhận chữ thường, số và gạch ngang.",
        );
      }
      // Kiểm tra trùng với danh mục khác
      const isDuplicate = memoryCategories.some(
        (c) =>
          !c.isDeleted &&
          c.id !== id &&
          c.slug.toLowerCase() === finalSlug.toLowerCase(),
      );
      if (isDuplicate) {
        throw new Error(
          `Đường dẫn "${finalSlug}" đã được sử dụng bởi danh mục khác.`,
        );
      }
      updatedSlug = finalSlug;
    }

    const updated: Category = {
      ...current,
      name: updatedName,
      slug: updatedSlug,
      description:
        input.description !== undefined
          ? input.description?.trim() || null
          : current.description,
      sortOrder:
        input.sortOrder !== undefined && Number(input.sortOrder) >= 0
          ? Number(input.sortOrder)
          : current.sortOrder,
      updatedAt: new Date().toISOString(),
    };

    memoryCategories[existingIndex] = updated;
    return updated;
  },

  async deleteCategory(id: string): Promise<{ success: boolean; id: string }> {
    await simulateNetworkLatency(350);

    const existing = memoryCategories.find((c) => c.id === id && !c.isDeleted);
    if (!existing) {
      throw new Error("Danh mục không tồn tại hoặc đã bị xóa trước đó.");
    }

    // Kiểm tra sản phẩm liên kết
    if (existing.productCount > 0) {
      throw new Error(
        "Không thể xóa danh mục này vì đang được sử dụng bởi sản phẩm. Hãy chuyển sản phẩm sang danh mục khác trước.",
      );
    }

    // Xóa mềm
    existing.isDeleted = true;
    existing.updatedAt = new Date().toISOString();

    return { success: true, id };
  },

  async getCategoryStats(): Promise<CategoryStatsData> {
    await simulateNetworkLatency(150);

    const activeList = memoryCategories.filter((c) => !c.isDeleted);
    const totalCategories = activeList.length;
    const activeCategories = activeList.filter(
      (c) => c.productCount > 0,
    ).length;
    const emptyCategories = activeList.filter(
      (c) => c.productCount === 0,
    ).length;
    const totalProductsLinked = activeList.reduce(
      (sum, item) => sum + (item.productCount || 0),
      0,
    );

    return {
      totalCategories,
      activeCategories,
      emptyCategories,
      totalProductsLinked,
    };
  },

  /**
   * Reset dữ liệu mock về danh sách ban đầu
   */
  async resetToInitialData(): Promise<void> {
    await simulateNetworkLatency(250);
    memoryCategories = JSON.parse(JSON.stringify(INITIAL_MOCK_CATEGORIES));
  },
};
