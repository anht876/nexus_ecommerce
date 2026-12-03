/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Model dữ liệu danh mục dùng cho UI. Backend vẫn hỗ trợ quan hệ cha/con.
 */
export type Category = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  depth: number;
  sortOrder: number;
  productCount: number;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CategoryApiModel = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parent_id: string | null;
  depth: number;
  sort_order: number;
  is_deleted: boolean;
  created_at: string | Date;
  updated_at: string | Date;
  product_count: number;
};

export type CategoryStatsApiModel = {
  total_categories: number;
  active_categories: number;
  empty_categories: number;
  total_products_linked: number;
};

export type CategoryApiListResult = {
  items: CategoryApiModel[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

/**
 * Các tham số truy vấn tìm kiếm, lọc và sắp xếp danh mục
 * Tương ứng với query params backend GET /api/v1/categories
 */
export type CategoryQuery = {
  search?: string;
  status?: "ALL" | "ACTIVE" | "EMPTY";
  sortBy?: "name" | "sortOrder" | "updatedAt" | "createdAt";
  sortDir?: "ASC" | "DESC";
  page?: number;
  limit?: number;
};

/**
 * Dữ liệu đầu vào khi Tạo mới danh mục
 * Tương ứng payload POST /api/v1/categories
 */
export type CreateCategoryInput = {
  name: string;
  slug?: string;
  description?: string | null;
  sortOrder?: number;
};

/**
 * Dữ liệu đầu vào khi Cập nhật danh mục
 * Tương ứng payload PATCH /api/v1/categories/:id
 */
export type UpdateCategoryInput = Partial<CreateCategoryInput>;

/**
 * Thống kê tổng quan cho 4 Summary Cards
 */
export type CategoryStatsData = {
  totalCategories: number; // Tổng danh mục
  activeCategories: number; // Danh mục đang sử dụng (có sản phẩm)
  emptyCategories: number; // Danh mục chưa có sản phẩm (0 SP)
  totalProductsLinked: number; // Tổng sản phẩm đang phân loại
};

/**
 * Kết quả phân trang danh sách
 */
export type PaginatedCategoryResult = {
  data: Category[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};
