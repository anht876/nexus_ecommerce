import { verifySkus } from "../api/catalogApi";
import type {
  SkuPresentation,
  SkuUnavailableReason,
  SkuVerifyResult,
} from "../types/catalogType";

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/** Gộp các thuộc tính phiên bản thành một nhãn ngắn, ví dụ "Đen · 256GB". */
export function formatVariantLabel(
  attributes: Record<string, unknown> | null | undefined,
): string {
  if (!attributes || typeof attributes !== "object") return "";
  const parts: string[] = [];
  for (const value of Object.values(attributes)) {
    if (typeof value === "string" && value.trim()) parts.push(value.trim());
    else if (typeof value === "number") parts.push(String(value));
  }
  return parts.join(" · ");
}

function readReason(value: unknown): SkuUnavailableReason | null {
  return value === "SKU_NOT_FOUND" ||
    value === "PRODUCT_NOT_ACTIVE" ||
    value === "SKU_INACTIVE"
    ? value
    : null;
}

function toPresentation(item: SkuVerifyResult): SkuPresentation {
  const sellable = typeof item.sellable === "boolean" ? item.sellable : null;
  const livePrice = toNumber(item.price);
  const compareAt = toNumber(item.compareAtPrice);
  const image = item.primaryImageUrl;

  return {
    productName: item.productName || undefined,
    variantLabel: formatVariantLabel(item.attributes),
    imageUrl: typeof image === "string" && image ? image : undefined,
    ...(compareAt !== undefined ? { originalPrice: compareAt } : {}),
    livePrice: livePrice ?? null,
    sellable,
    unavailableReason: sellable === false ? readReason(item.reason) : null,
  };
}

/**
 * Lấy phần trình bày và tình trạng bán cho các mã hàng trong giỏ.
 * Mã hàng nào máy chủ không trả về sẽ được bỏ qua, giỏ hàng vẫn hiển thị
 * bằng dữ liệu đã lưu kèm từng dòng.
 */
export async function loadSkuPresentations(
  skuIds: string[],
): Promise<Map<string, SkuPresentation>> {
  const verified = await verifySkus(skuIds);
  const result = new Map<string, SkuPresentation>();
  for (const [skuId, item] of verified) {
    result.set(skuId, toPresentation(item));
  }
  return result;
}
