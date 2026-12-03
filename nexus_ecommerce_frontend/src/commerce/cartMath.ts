import type { CartGroup, CartLine, CartTotals } from "../types/commerceType";

/** Giới hạn số lượng mỗi dòng khi chưa biết tồn kho (khớp cấu hình máy chủ). */
export const MAX_LINE_QUANTITY = 999;

/** Tồn kho chưa được cung cấp cho dòng này. */
export function isStockUnknown(line: CartLine): boolean {
  return line.availableStock === null;
}

/**
 * Dòng có thể chọn để thanh toán.
 * Khi chưa có số liệu tồn kho hoặc tình trạng bán, dòng vẫn được chọn và
 * máy chủ sẽ là nơi xác nhận cuối cùng lúc đặt hàng.
 */
export function isPurchasable(line: CartLine): boolean {
  if (line.sellable === false) return false;
  if (line.availableStock === null) return true;
  return line.availableStock > 0 && line.quantity <= line.availableStock;
}

export type LineIssue = "UNAVAILABLE" | "OUT_OF_STOCK" | "OVER_STOCK" | null;

export function getLineIssue(line: CartLine): LineIssue {
  if (line.sellable === false) return "UNAVAILABLE";
  if (line.availableStock === null) return null;
  if (line.availableStock <= 0) return "OUT_OF_STOCK";
  if (line.quantity > line.availableStock) return "OVER_STOCK";
  return null;
}

export type PriceChange = {
  direction: "UP" | "DOWN";
  delta: number;
};

/**
 * So sánh giá hiện tại với giá đã lưu lúc thêm vào giỏ.
 * Trả về `null` khi chưa đọc được giá hiện tại hoặc giá không đổi.
 */
export function getPriceChange(line: CartLine): PriceChange | null {
  if (line.livePrice === null || line.livePrice === line.unitPrice) return null;
  const delta = Math.abs(line.livePrice - line.unitPrice);
  if (delta === 0) return null;
  return {
    direction: line.livePrice > line.unitPrice ? "UP" : "DOWN",
    delta,
  };
}

/** Số lượng tối đa cho ô nhập của một dòng. */
export function maxQuantityFor(line: CartLine): number {
  return line.availableStock === null ? MAX_LINE_QUANTITY : line.availableStock;
}

/**
 * Gom theo gian hàng, giữ thứ tự xuất hiện đầu tiên.
 * Mỗi gian hàng là một đơn riêng nên phí vận chuyển và mã giảm giá của
 * gian hàng được tính tách biệt ở bước thanh toán.
 */
export function groupLines(lines: CartLine[]): CartGroup[] {
  const groups = new Map<string, CartGroup>();
  for (const line of lines) {
    const key = line.seller.id;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        seller: line.seller,
        ...(line.warehouse ? { warehouse: line.warehouse } : {}),
        lines: [],
      };
      groups.set(key, group);
    }
    group.lines.push(line);
  }
  return [...groups.values()];
}

/**
 * Tóm tắt chi phí cho các dòng đang chọn.
 *   Tạm tính  = tổng theo giá gốc
 *   Tiết kiệm = tổng chênh lệch giữa giá gốc và giá bán
 *   Tổng      = Tạm tính − Tiết kiệm (chưa gồm phí vận chuyển và mã giảm giá, tính ở bước thanh toán)
 * Chỉ để hiển thị: số tiền cuối cùng do máy chủ xác nhận khi đặt hàng.
 */
export function summarize(
  lines: CartLine[],
  selectedIds: ReadonlySet<string>,
): CartTotals {
  let selectedCount = 0;
  let selectedQuantity = 0;
  let subtotal = 0;
  let total = 0;
  for (const line of lines) {
    if (!selectedIds.has(line.id) || !isPurchasable(line)) continue;
    selectedCount += 1;
    selectedQuantity += line.quantity;
    subtotal += line.originalPrice * line.quantity;
    total += line.unitPrice * line.quantity;
  }
  return {
    selectedCount,
    selectedQuantity,
    subtotal,
    savings: subtotal - total,
    total,
  };
}

/**
 * Các dòng giỏ hàng gửi lên BE khi thanh toán: đã tick và mua được.
 * Lọc giống `summarize` để số tiền BE tính khớp với tổng hiển trên giao diện.
 */
export function selectedCheckoutItemIds(
  lines: CartLine[],
  selectedIds: ReadonlySet<string>,
): string[] {
  return lines
    .filter((line) => selectedIds.has(line.id) && isPurchasable(line))
    .map((line) => line.id);
}
