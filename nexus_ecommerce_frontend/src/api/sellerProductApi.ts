import type { AxiosResponse } from "axios";
import { catalogClient } from "./axiosConfig";
import { getTokenUserId, isSessionExpired } from "../utils/tokenUtils";
import type { ApiEnvelope } from "../types/apiType";
import type {
  ProductCategory,
  SellerImagePayload,
  SellerImageUpload,
  SellerProduct,
  SellerProductImage,
  SellerProductList,
  SellerProductPayload,
  SellerProductQuery,
  SellerProductSku,
  SellerProductStatus,
  SellerProductUpdatePayload,
  SellerInventoryState,
  SellerSkuPayload,
} from "../types/sellerProductType";

type ApiResponse<T> = AxiosResponse<ApiEnvelope<T>>;

type BackendProduct = Record<string, unknown>;

type ImageResponse = {
  id: string;
  url: string;
  storage_key?: string | null;
  alt_text?: string | null;
  sort_order?: number;
  is_primary?: boolean;
};

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INVALID_PRODUCT_DATA_MESSAGE =
  "Dữ liệu sản phẩm không hợp lệ. Vui lòng tải lại.";
const INVALID_SESSION_MESSAGE =
  "Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.";

function requireUuidV4(value: unknown): string {
  if (typeof value !== "string" || !UUID_V4_PATTERN.test(value)) {
    throw new Error(INVALID_PRODUCT_DATA_MESSAGE);
  }
  return value;
}

function optionalUuidV4(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return requireUuidV4(value);
}

function requireValidSession(): void {
  const userId = getTokenUserId();
  if (isSessionExpired() || !userId || !UUID_V4_PATTERN.test(userId)) {
    throw new Error(INVALID_SESSION_MESSAGE);
  }
}

function mapCatalogError(error: unknown): Error {
  if (error instanceof Error && /uuid v ?4/i.test(error.message)) {
    return new Error(INVALID_SESSION_MESSAGE);
  }
  return error instanceof Error
    ? error
    : new Error("Không thể tải dữ liệu sản phẩm. Vui lòng thử lại.");
}

function withCatalogErrorHandling<T>(request: Promise<T>): Promise<T> {
  return request.catch((error) => Promise.reject(mapCatalogError(error)));
}

function unwrap<T>(response: ApiResponse<T>): T {
  const body = response.data;
  return body.data === undefined ? (body as T) : body.data;
}

function normalizeImage(value: ImageResponse): SellerProductImage {
  return {
    id: requireUuidV4(value.id),
    url: String(value.url ?? ""),
    storageKey: value.storage_key ?? null,
    altText: value.alt_text ?? null,
    sortOrder: Number(value.sort_order ?? 0),
    isPrimary: Boolean(value.is_primary),
  };
}

function normalizeSku(value: BackendProduct): SellerProductSku {
  return {
    id: requireUuidV4(value.id),
    skuCode: String(value.sku_code ?? ""),
    attributes: (value.attributes as Record<string, string> | null) ?? null,
    price: Number(value.price ?? 0),
    compareAtPrice:
      value.compare_at_price === null || value.compare_at_price === undefined
        ? null
        : Number(value.compare_at_price),
    barcode: (value.barcode as string | null) ?? null,
    weightGrams: (value.weight_grams as number | null) ?? null,
    lengthMm: (value.length_mm as number | null) ?? null,
    widthMm: (value.width_mm as number | null) ?? null,
    heightMm: (value.height_mm as number | null) ?? null,
    isActive: Boolean(value.is_active),
    currency: String(value.currency ?? "VND"),
    totalQty: value.total_qty == null ? null : Number(value.total_qty),
    availableQty:
      value.available_qty == null ? null : Number(value.available_qty),
    reservedQty: value.reserved_qty == null ? null : Number(value.reserved_qty),
    unavailableQty:
      value.unavailable_qty == null ? null : Number(value.unavailable_qty),
    inventoryState: String(
      value.inventory_state ?? "KHONG_XAC_DINH",
    ) as SellerInventoryState,
  };
}

function normalizeProduct(value: BackendProduct): SellerProduct {
  return {
    id: requireUuidV4(value.id),
    name: String(value.name ?? ""),
    slug: String(value.slug ?? ""),
    description: (value.description as string | null) ?? null,
    descriptionHtml: (value.description_html as string | null) ?? null,
    brand: (value.brand as string | null) ?? null,
    categoryId: optionalUuidV4(value.category_id),
    sellerId: requireUuidV4(value.seller_id),
    status: value.status as SellerProductStatus,
    createdAt: String(value.created_at ?? ""),
    updatedAt: String(value.updated_at ?? ""),
    inventoryState: String(
      value.inventory_state ?? "KHONG_XAC_DINH",
    ) as SellerInventoryState,
    skus: Array.isArray(value.skus)
      ? value.skus.map((sku) => normalizeSku(sku as BackendProduct))
      : undefined,
    images: Array.isArray(value.images)
      ? value.images.map((image) => normalizeImage(image as ImageResponse))
      : undefined,
  };
}

export function listSellerProducts(
  query: SellerProductQuery = {},
): Promise<SellerProductList> {
  try {
    requireValidSession();
  } catch (error) {
    return Promise.reject(error);
  }
  return withCatalogErrorHandling(
    catalogClient
      .get<ApiEnvelope<SellerProductList>>("/products/mine", {
        params: query,
      })
      .then((response) => {
        const result = unwrap(response as ApiResponse<SellerProductList>);
        return {
          ...result,
          items: result.items.map((item) =>
            normalizeProduct(item as BackendProduct),
          ),
        };
      }),
  );
}

export function getSellerProduct(id: string): Promise<SellerProduct> {
  const productId = requireUuidV4(id);
  return withCatalogErrorHandling(
    catalogClient
      .get<ApiEnvelope<BackendProduct>>(
        `/products/${encodeURIComponent(productId)}`,
      )
      .then((response) => normalizeProduct(unwrap(response))),
  );
}

export function listProductCategories(): Promise<ProductCategory[]> {
  try {
    requireValidSession();
  } catch (error) {
    return Promise.reject(error);
  }
  return withCatalogErrorHandling(
    catalogClient
      .get<ApiEnvelope<{ items: Array<BackendProduct> }>>("/categories")
      .then((response) => {
        const result = unwrap(response);
        return result.items.map((item) => ({
          id: requireUuidV4(item.id),
          name: String(item.name ?? ""),
        }));
      }),
  );
}

export function createSellerProduct(
  payload: SellerProductPayload,
): Promise<SellerProduct> {
  return withCatalogErrorHandling(
    catalogClient
      .post<ApiEnvelope<BackendProduct>>("/products", payload)
      .then((response) => normalizeProduct(unwrap(response))),
  );
}

export function updateSellerProduct(
  id: string,
  payload: SellerProductUpdatePayload,
): Promise<SellerProduct> {
  const productId = requireUuidV4(id);
  return withCatalogErrorHandling(
    catalogClient
      .patch<ApiEnvelope<BackendProduct>>(
        `/products/${encodeURIComponent(productId)}`,
        payload,
      )
      .then((response) => normalizeProduct(unwrap(response))),
  );
}

export function changeSellerProductStatus(
  id: string,
  newStatus: SellerProductStatus,
): Promise<SellerProduct> {
  const productId = requireUuidV4(id);
  return withCatalogErrorHandling(
    catalogClient
      .post<ApiEnvelope<BackendProduct>>(
        `/products/${encodeURIComponent(productId)}/status`,
        { newStatus },
      )
      .then((response) => normalizeProduct(unwrap(response))),
  );
}

export function deleteSellerProduct(id: string): Promise<void> {
  const productId = requireUuidV4(id);
  return withCatalogErrorHandling(
    catalogClient
      .delete(`/products/${encodeURIComponent(productId)}`)
      .then(() => undefined),
  );
}

export function addSellerProductSku(
  productId: string,
  payload: SellerSkuPayload,
): Promise<SellerProductSku> {
  const validProductId = requireUuidV4(productId);
  return withCatalogErrorHandling(
    catalogClient
      .post<ApiEnvelope<BackendProduct>>(
        `/products/${encodeURIComponent(validProductId)}/skus`,
        payload,
      )
      .then((response) => normalizeSku(unwrap(response))),
  );
}

export function updateSellerProductSku(
  productId: string,
  skuId: string,
  payload: SellerSkuPayload,
): Promise<SellerProductSku> {
  const validProductId = requireUuidV4(productId);
  const validSkuId = requireUuidV4(skuId);
  return withCatalogErrorHandling(
    catalogClient
      .patch<ApiEnvelope<BackendProduct>>(
        `/products/${encodeURIComponent(validProductId)}/skus/${encodeURIComponent(validSkuId)}`,
        payload,
      )
      .then((response) => normalizeSku(unwrap(response))),
  );
}

export function deleteSellerProductSku(
  productId: string,
  skuId: string,
): Promise<void> {
  const validProductId = requireUuidV4(productId);
  const validSkuId = requireUuidV4(skuId);
  return withCatalogErrorHandling(
    catalogClient
      .delete(
        `/products/${encodeURIComponent(validProductId)}/skus/${encodeURIComponent(validSkuId)}`,
      )
      .then(() => undefined),
  );
}

export function uploadSellerProductImage(
  productId: string,
  upload: SellerImageUpload,
): Promise<SellerProductImage> {
  const validProductId = requireUuidV4(productId);
  const formData = new FormData();
  formData.append("file", upload.file, upload.file.name);
  return withCatalogErrorHandling(
    catalogClient
      .post<ApiEnvelope<BackendProduct>>(
        `/products/${encodeURIComponent(validProductId)}/images/upload`,
        formData,
      )
      .then((response) => normalizeImage(unwrap(response) as ImageResponse)),
  );
}

export function addSellerProductImage(
  productId: string,
  payload: SellerImagePayload,
): Promise<SellerProductImage> {
  const validProductId = requireUuidV4(productId);
  return withCatalogErrorHandling(
    catalogClient
      .post<ApiEnvelope<BackendProduct>>(
        `/products/${encodeURIComponent(validProductId)}/images`,
        payload,
      )
      .then((response) => normalizeImage(unwrap(response) as ImageResponse)),
  );
}

export function updateSellerProductImage(
  productId: string,
  imageId: string,
  payload: SellerImagePayload,
): Promise<SellerProductImage> {
  const validProductId = requireUuidV4(productId);
  const validImageId = requireUuidV4(imageId);
  return withCatalogErrorHandling(
    catalogClient
      .patch<ApiEnvelope<BackendProduct>>(
        `/products/${encodeURIComponent(validProductId)}/images/${encodeURIComponent(validImageId)}`,
        payload,
      )
      .then((response) => normalizeImage(unwrap(response) as ImageResponse)),
  );
}

export function deleteSellerProductImage(
  productId: string,
  imageId: string,
): Promise<void> {
  const validProductId = requireUuidV4(productId);
  const validImageId = requireUuidV4(imageId);
  return withCatalogErrorHandling(
    catalogClient
      .delete(
        `/products/${encodeURIComponent(validProductId)}/images/${encodeURIComponent(validImageId)}`,
      )
      .then(() => undefined),
  );
}
