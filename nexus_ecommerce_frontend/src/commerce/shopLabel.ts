/** Mã nhóm dùng cho các sản phẩm chưa xác định được gian hàng. */
export const UNKNOWN_SHOP_ID = "unknown-shop";

/**
 * Hệ thống sản phẩm hiện chỉ lưu mã định danh của gian hàng, chưa có tên hiển
 * thị. Rút gọn mã thành nhãn ngắn, ổn định để người dùng phân biệt được các
 * gian hàng khác nhau trong giỏ.
 */
export function shopLabelFromId(shopId: unknown): string {
  if (typeof shopId !== "string" || !shopId.trim()) return "Gian hàng Nexus";
  if (shopId === UNKNOWN_SHOP_ID) return "Gian hàng Nexus";
  const compact = shopId.replace(/-/g, "").slice(0, 6).toUpperCase();
  return compact ? `Gian hàng #${compact}` : "Gian hàng Nexus";
}

export function shopIdOrFallback(shopId: unknown): string {
  return typeof shopId === "string" && shopId.trim()
    ? shopId.trim()
    : UNKNOWN_SHOP_ID;
}
