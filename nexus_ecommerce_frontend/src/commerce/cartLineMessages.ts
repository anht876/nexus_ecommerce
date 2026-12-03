import type { CartLineUnavailableReason } from "../types/commerceType";

const unavailableLabels: Record<CartLineUnavailableReason, string> = {
  PRODUCT_NOT_ACTIVE: "Sản phẩm đã ngừng bán",
  SKU_INACTIVE: "Phiên bản này không còn được bán",
  SKU_NOT_FOUND: "Sản phẩm không còn tồn tại",
};

const unavailableHints: Record<CartLineUnavailableReason, string> = {
  PRODUCT_NOT_ACTIVE: "Người bán đã tạm dừng bán sản phẩm này.",
  SKU_INACTIVE: "Bạn có thể chọn một phiên bản khác của sản phẩm này.",
  SKU_NOT_FOUND: "Sản phẩm đã được xoá khỏi gian hàng.",
};

/** Nhãn ngắn hiển thị trên dòng giỏ hàng khi sản phẩm không còn bán. */
export function unavailableLabel(
  reason: CartLineUnavailableReason | null,
): string {
  if (!reason) return "Không thể đặt mua";
  return unavailableLabels[reason];
}

/** Câu giải thích đi kèm, giúp người mua biết nên làm gì tiếp. */
export function unavailableHint(
  reason: CartLineUnavailableReason | null,
): string {
  if (!reason) return "Vui lòng xoá sản phẩm này để tiếp tục thanh toán.";
  return unavailableHints[reason];
}
