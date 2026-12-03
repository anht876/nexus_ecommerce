import { buildMockCart } from "./cart";
import { getMockCartLines } from "../../api/commerceCartApi";
import type { CheckoutQuote, DirectBuyIntent } from "../../types/checkoutType";
import type { CartLine } from "../../types/commerceType";
import { buildMockVouchers } from "./vouchers";
import {
  calculateVoucherDiscount,
  getEligibleSubtotal,
} from "../voucherEstimate";

function money(value: number): string {
  return String(Math.round(value));
}

function selectedLines(ids: string[]): CartLine[] {
  const lines = getMockCartLines();
  return lines.filter((line) => ids.includes(line.id));
}

function quoteLines(lines: CartLine[]) {
  return lines.map((line) => ({
    skuId: line.skuId,
    quantity: line.quantity,
    unitPriceAmount: money(line.unitPrice),
    lineTotalAmount: money(line.unitPrice * line.quantity),
    productSnapshot: {
      name: line.productName,
      shopId: line.seller.id,
      shopName: line.seller.name,
    },
  }));
}

export function getMockCheckoutQuote(
  selectedCartItemIds: string[],
  promotionCode: string,
  directBuy?: DirectBuyIntent,
): CheckoutQuote {
  const lines = directBuy
    ? getMockCartLines()
        .filter((line) => line.skuId === directBuy.skuId)
        .map((line) => ({
          ...line,
          quantity: directBuy.quantity,
        }))
    : selectedLines(selectedCartItemIds);
  const subtotal = lines.reduce(
    (sum, line) => sum + line.unitPrice * line.quantity,
    0,
  );
  const voucher = buildMockVouchers().find(
    (item) => item.code === promotionCode.trim().toUpperCase(),
  );
  const selectedIds = new Set(lines.map((line) => line.id));
  const eligibleSubtotal = voucher
    ? getEligibleSubtotal(voucher, lines, selectedIds)
    : 0;
  const applied =
    voucher && eligibleSubtotal >= voucher.minOrderValue ? voucher : null;
  const appliedDiscount = applied
    ? calculateVoucherDiscount(applied, eligibleSubtotal)
    : 0;

  return {
    checkoutSessionId: `mock-checkout-${Date.now()}`,
    status: "RESERVED",
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    lines: quoteLines(lines),
    pricing: {
      currencyCode: "VND",
      subtotalAmount: money(subtotal),
      discountAmount: money(appliedDiscount),
      totalAmount: money(subtotal - appliedDiscount),
      promotion: applied
        ? {
            id: applied.id,
            code: applied.code,
            scope: applied.scope,
            shopId: applied.shopId ?? null,
          }
        : null,
    },
  };
}
