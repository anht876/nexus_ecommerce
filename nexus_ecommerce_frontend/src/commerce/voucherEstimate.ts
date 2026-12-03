import { isPurchasable } from "./cartMath";
import { getVoucherStatus } from "./voucherUtils";
import { formatVnd } from "../lib/format";
import type { CartLine, Voucher, VoucherEstimate } from "../types/commerceType";

/**
 * Tạm tính đủ điều kiện, giống cách BE tính (`checkout-pricing.service.ts`):
 * mã toàn sàn dùng tổng các dòng, mã cửa hàng chỉ dùng các dòng của cửa hàng đó.
 * Giá dòng là đơn giá đang bán × số lượng.
 */
export function getEligibleSubtotal(
  voucher: Voucher,
  lines: CartLine[],
  selectedIds: ReadonlySet<string>,
): number {
  return lines
    .filter((line) => selectedIds.has(line.id) && isPurchasable(line))
    .filter(
      (line) => voucher.scope !== "SHOP" || line.seller.id === voucher.shopId,
    )
    .reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
}

/** Cùng công thức với `calculatePromotionDiscount` ở BE (làm tròn nửa lên, giới hạn trần). */
export function calculateVoucherDiscount(
  voucher: Voucher,
  eligibleSubtotal: number,
): number {
  let discount =
    voucher.kind === "PERCENT"
      ? Math.round((eligibleSubtotal * voucher.discountValue) / 100)
      : voucher.discountValue;
  if (voucher.maxDiscount !== undefined) {
    discount = Math.min(discount, voucher.maxDiscount);
  }
  return Math.max(0, Math.min(discount, eligibleSubtotal));
}

export function estimateVoucher(
  voucher: Voucher,
  lines: CartLine[],
  selectedIds: ReadonlySet<string>,
  now: Date = new Date(),
): VoucherEstimate {
  const eligibleSubtotal = getEligibleSubtotal(voucher, lines, selectedIds);
  const ineligible = (
    reason: VoucherEstimate["reason"],
    missingAmount?: number,
  ): VoucherEstimate => ({
    eligible: false,
    discount: 0,
    eligibleSubtotal,
    reason,
    missingAmount,
  });

  const status = getVoucherStatus(voucher, now);
  if (status === "UPCOMING") return ineligible("NOT_STARTED");
  if (status === "EXPIRED") return ineligible("EXPIRED");
  if (voucher.kind === "FREESHIP") return ineligible("FREESHIP_AT_CHECKOUT");
  if (selectedIds.size === 0) return ineligible("NO_SELECTION");
  if (eligibleSubtotal === 0) {
    return ineligible(voucher.scope === "SHOP" ? "OTHER_SHOP" : "NO_SELECTION");
  }
  if (eligibleSubtotal < voucher.minOrderValue) {
    return ineligible("MIN_ORDER", voucher.minOrderValue - eligibleSubtotal);
  }
  return {
    eligible: true,
    discount: calculateVoucherDiscount(voucher, eligibleSubtotal),
    eligibleSubtotal,
  };
}

export function describeIneligible(estimate: VoucherEstimate): string {
  switch (estimate.reason) {
    case "NOT_STARTED":
      return "Mã chưa đến thời gian áp dụng.";
    case "EXPIRED":
      return "Mã đã hết hạn.";
    case "NO_SELECTION":
      return "Chọn sản phẩm để áp dụng mã.";
    case "OTHER_SHOP":
      return "Chỉ áp dụng cho sản phẩm của cửa hàng phát hành mã.";
    case "MIN_ORDER":
      return `Mua thêm ${formatVnd(estimate.missingAmount ?? 0)} để dùng mã.`;
    case "FREESHIP_AT_CHECKOUT":
      return "Ưu đãi vận chuyển được tính ở bước thanh toán.";
    default:
      return "";
  }
}

/** Sắp xếp: mã dùng được (giảm nhiều nhất trước), sau đó các mã chưa đủ điều kiện. */
export function rankVouchers(
  vouchers: Voucher[],
  lines: CartLine[],
  selectedIds: ReadonlySet<string>,
): Array<{ voucher: Voucher; estimate: VoucherEstimate }> {
  const now = new Date();
  return vouchers
    .map((voucher) => ({
      voucher,
      estimate: estimateVoucher(voucher, lines, selectedIds, now),
    }))
    .filter(({ estimate }) => estimate.reason !== "EXPIRED")
    .sort((a, b) => {
      if (a.estimate.eligible !== b.estimate.eligible) {
        return a.estimate.eligible ? -1 : 1;
      }
      return b.estimate.discount - a.estimate.discount;
    });
}
