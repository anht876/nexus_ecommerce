import type { AxiosResponse } from "axios";
import { catalogClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  Category,
  CategoryApiListResult,
  CategoryApiModel,
  CategoryQuery,
  CategoryStatsApiModel,
  CategoryStatsData,
  CreateCategoryInput,
  PaginatedCategoryResult,
  UpdateCategoryInput,
} from "../types/categoryType";

type ApiResponse<T> = AxiosResponse<ApiEnvelope<T> | T>;

type CategoryApiQuery = {
  search?: string;
  sortBy?: "name" | "sort_order" | "created_at";
  sortDir?: "ASC" | "DESC";
  productStatus?: "ACTIVE" | "EMPTY";
  page?: number;
  limit?: number;
};

function unwrap<T>(response: ApiResponse<T>): T {
  const body = response.data;
  if (typeof body === "object" && body !== null && "data" in body) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}

function mapCategory(value: CategoryApiModel): Category {
  return {
    id: value.id,
    name: value.name,
    slug: value.slug,
    description: value.description,
    parentId: value.parent_id,
    depth: value.depth,
    sortOrder: value.sort_order,
    productCount: Number(value.product_count ?? 0),
    isDeleted: value.is_deleted,
    createdAt: String(value.created_at),
    updatedAt: String(value.updated_at),
  };
}

function toApiQuery(query: CategoryQuery): CategoryApiQuery {
  const sortBy =
    query.sortBy === "name"
      ? "name"
      : query.sortBy === "sortOrder"
        ? "sort_order"
        : "created_at";

  return {
    search: query.search || undefined,
    productStatus:
      query.status && query.status !== "ALL" ? query.status : undefined,
    sortBy,
    sortDir: query.sortDir,
    page: query.page,
    limit: query.limit,
  };
}

function toCreatePayload(input: CreateCategoryInput) {
  return {
    name: input.name,
    slug: input.slug || undefined,
    description: input.description || undefined,
    sortOrder: input.sortOrder,
  };
}

function toUpdatePayload(input: UpdateCategoryInput) {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.slug !== undefined ? { slug: input.slug } : {}),
    ...(input.description !== undefined
      ? { description: input.description || undefined }
      : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
  };
}

export function listCategories(
  query: CategoryQuery = {},
): Promise<PaginatedCategoryResult> {
  return catalogClient
    .get<ApiEnvelope<CategoryApiListResult>>("/categories", {
      params: toApiQuery(query),
    })
    .then((response) => {
      const result = unwrap(response as ApiResponse<CategoryApiListResult>);
      return {
        data: result.items.map(mapCategory),
        total: result.pagination.total,
        page: result.pagination.page,
        limit: result.pagination.limit,
        totalPages: result.pagination.totalPages,
      };
    });
}

export function getCategoryById(id: string): Promise<Category> {
  return catalogClient
    .get<ApiEnvelope<CategoryApiModel>>(`/categories/${encodeURIComponent(id)}`)
    .then((response) => mapCategory(unwrap(response)));
}

export function createCategory(input: CreateCategoryInput): Promise<Category> {
  const payload = toCreatePayload(input);
  return catalogClient
    .post<ApiEnvelope<CategoryApiModel>>("/categories", payload)
    .then((response) => mapCategory(unwrap(response)));
}

export function updateCategory(
  id: string,
  input: UpdateCategoryInput,
): Promise<Category> {
  const payload = toUpdatePayload(input);
  return catalogClient
    .patch<ApiEnvelope<CategoryApiModel>>(
      `/categories/${encodeURIComponent(id)}`,
      payload,
    )
    .then((response) => mapCategory(unwrap(response)));
}

export function deleteCategory(
  id: string,
): Promise<{ success: boolean; id: string }> {
  return catalogClient
    .delete(`/categories/${encodeURIComponent(id)}`)
    .then(() => ({ success: true, id }));
}

export function getCategoryStats(): Promise<CategoryStatsData> {
  return catalogClient
    .get<ApiEnvelope<CategoryStatsApiModel>>("/categories/stats")
    .then((response) => {
      const result = unwrap(response);
      return {
        totalCategories: Number(result.total_categories),
        activeCategories: Number(result.active_categories),
        emptyCategories: Number(result.empty_categories),
        totalProductsLinked: Number(result.total_products_linked),
      };
    });
}
