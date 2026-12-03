/** Lý do một mã hàng không còn bán được, do máy chủ sản phẩm trả về. */
export type SkuUnavailableReason =
  "SKU_NOT_FOUND" | "PRODUCT_NOT_ACTIVE" | "SKU_INACTIVE";

/** Một mục trong kết quả kiểm tra mã hàng. */
export interface SkuVerifyResult {
  skuId: string;
  found: boolean;
  sellable: boolean;
  reason?: SkuUnavailableReason;
  skuCode?: string;
  price?: number;
  compareAtPrice?: number;
  currency?: string;
  attributes?: Record<string, unknown> | null;
  primaryImageUrl?: string | null;
  productName?: string;
}

export interface SkuVerifyResponse {
  results: SkuVerifyResult[];
  summary: {
    requested: number;
    sellable: number;
    notSellable: number;
  };
}

/**
 * Chi tiết sản phẩm công khai.
 * Máy chủ trả về tên trường theo kiểu gạch dưới (`compare_at_price`).
 */
export interface CatalogDetailImage {
  id?: string;
  url?: string;
  alt_text?: string | null;
  sort_order?: number;
  is_primary?: boolean;
}

export type CatalogInventoryState =
  "CHUA_NHAP_KHO" | "HET_HANG" | "DANG_CON_HANG" | "KHONG_XAC_DINH";

export interface CatalogDetailSku {
  id?: string;
  sku_code?: string;
  attributes?: Record<string, unknown> | null;
  price?: number | string | null;
  compare_at_price?: number | string | null;
  barcode?: string | null;
  weight_grams?: number | null;
  length_mm?: number | null;
  width_mm?: number | null;
  height_mm?: number | null;
  is_active?: boolean;
  currency?: string;
  total_qty?: string | number | null;
  available_qty?: string | number | null;
  reserved_qty?: string | number | null;
  unavailable_qty?: string | number | null;
  inventory_state?: CatalogInventoryState;
}

export interface CatalogProductDetail {
  id: string;
  name?: string;
  slug?: string;
  description?: string | null;
  brand?: string | null;
  status?: string;
  category_id?: string | null;
  seller_id?: string | null;
  created_at?: string;
  updated_at?: string;
  inventory_state?: CatalogInventoryState;
  skus?: CatalogDetailSku[];
  images?: CatalogDetailImage[];
}

/** Thông tin bổ sung cho một dòng giỏ hàng sau khi kiểm tra với máy chủ. */
export interface SkuPresentation {
  productName?: string;
  variantLabel?: string;
  imageUrl?: string;
  originalPrice?: number;
  /** Giá hiện tại; `null` khi không đọc được. */
  livePrice: number | null;
  /** `null` khi không kiểm tra được tình trạng bán. */
  sellable: boolean | null;
  unavailableReason: SkuUnavailableReason | null;
}
