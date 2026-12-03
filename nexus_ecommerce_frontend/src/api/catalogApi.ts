import { commerceClient } from "./axiosConfig";
import type {
  CatalogProductDetail,
  SkuVerifyResponse,
  SkuVerifyResult,
} from "../types/catalogType";

type MaybeEnvelope<T> = T | { data?: T };

/** Máy chủ sản phẩm giới hạn 100 mã hàng mỗi lần kiểm tra. */
const MAX_SKUS_PER_REQUEST = 100;

function unwrap<T>(payload: MaybeEnvelope<T>): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    const inner = (payload as { data?: T }).data;
    if (inner !== undefined) return inner;
  }
  return payload as T;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

async function verifyChunk(skuIds: string[]): Promise<SkuVerifyResult[]> {
  try {
    const response = await commerceClient.post<
      MaybeEnvelope<SkuVerifyResponse>
    >("/skus/verify", { skuIds });
    const body = unwrap(response.data);
    return Array.isArray(body?.results) ? body.results : [];
  } catch {
    // Thiếu thông tin bổ sung không được phép làm hỏng giỏ hàng.
    return [];
  }
}

/**
 * Kiểm tra nhiều mã hàng trong một lần gọi để lấy tên, ảnh, phiên bản,
 * giá hiện tại và tình trạng còn bán. Không cần đăng nhập nên dùng được
 * cho cả giỏ hàng của khách chưa có tài khoản.
 */
export async function verifySkus(
  skuIds: string[],
): Promise<Map<string, SkuVerifyResult>> {
  const unique = [...new Set(skuIds.filter(Boolean))];
  const result = new Map<string, SkuVerifyResult>();
  if (unique.length === 0) return result;

  const batches = await Promise.all(
    chunk(unique, MAX_SKUS_PER_REQUEST).map((batch) => verifyChunk(batch)),
  );

  for (const batch of batches) {
    for (const item of batch) {
      if (item?.skuId) result.set(item.skuId, item);
    }
  }
  return result;
}

/**
 * Đọc chi tiết đầy đủ của một sản phẩm: mô tả, hình ảnh, thông số và
 * các phiên bản khác. Chỉ gọi khi người dùng mở xem chi tiết.
 */
export async function fetchProductDetail(
  productId: string,
): Promise<CatalogProductDetail> {
  const response = await commerceClient.get<
    MaybeEnvelope<CatalogProductDetail>
  >(`/products/${encodeURIComponent(productId)}`);
  const product = unwrap(response.data);
  if (!product || typeof product !== "object" || !product.id) {
    throw new Error("PRODUCT_DETAIL_EMPTY");
  }
  return product;
}
