import { useMemo } from "react";
import { estimateVoucher, rankVouchers } from "../commerce/voucherEstimate";
import { useVouchers } from "./useVouchers";
import type { CartLine, Voucher, VoucherEstimate } from "../types/commerceType";
import type { CheckoutQuoteLine, DirectBuyIntent } from "../types/checkoutType";

interface UseCheckoutVouchersArgs {
  cartLines: CartLine[];
  selected: ReadonlySet<string>;
  quoteLines?: CheckoutQuoteLine[];
  directBuy?: DirectBuyIntent;
  promotionCode: string;
}

interface UseCheckoutVouchersResult {
  rankedVouchers: Array<{ voucher: Voucher; estimate: VoucherEstimate }>;
  selectedVoucherEstimate: VoucherEstimate | null;
  shopNames: Record<string, string>;
  vouchersLoading: boolean;
  vouchersError: string;
  reloadVouchers: () => void;
}

function quoteLinesToCartLines(lines: CheckoutQuoteLine[]): CartLine[] {
  return lines.map((line) => ({
    id: line.skuId,
    skuId: line.skuId,
    productName:
      typeof line.productSnapshot.name === "string"
        ? line.productSnapshot.name
        : "Sản phẩm",
    unitPrice: Number(line.unitPriceAmount),
    originalPrice: Number(line.unitPriceAmount),
    livePrice: Number(line.unitPriceAmount),
    quantity: line.quantity,
    availableStock: null,
    sellable: true,
    unavailableReason: null,
    seller: {
      id:
        typeof line.productSnapshot.shopId === "string"
          ? line.productSnapshot.shopId
          : "",
      name:
        typeof line.productSnapshot.shopName === "string"
          ? line.productSnapshot.shopName
          : "Gian hàng Nexus",
    },
  }));
}

export function useCheckoutVouchers({
  cartLines,
  selected,
  quoteLines = [],
  directBuy,
  promotionCode,
}: UseCheckoutVouchersArgs): UseCheckoutVouchersResult {
  const {
    vouchers,
    loading: vouchersLoading,
    errorMessage: vouchersError,
    reload: reloadVouchers,
  } = useVouchers();
  const voucherLines = useMemo(
    () => (directBuy ? quoteLinesToCartLines(quoteLines) : cartLines),
    [cartLines, directBuy, quoteLines],
  );
  const selectedIds = useMemo(
    () => (directBuy ? new Set(voucherLines.map((line) => line.id)) : selected),
    [directBuy, selected, voucherLines],
  );
  const rankedVouchers = useMemo(
    () => rankVouchers(vouchers, voucherLines, selectedIds),
    [selectedIds, voucherLines, vouchers],
  );
  const selectedVoucher = useMemo(
    () =>
      vouchers.find((voucher) => voucher.code.toUpperCase() === promotionCode),
    [promotionCode, vouchers],
  );
  const selectedVoucherEstimate = useMemo(
    () =>
      selectedVoucher
        ? estimateVoucher(selectedVoucher, voucherLines, selectedIds)
        : null,
    [selectedIds, selectedVoucher, voucherLines],
  );
  const shopNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const line of voucherLines) names[line.seller.id] = line.seller.name;
    return names;
  }, [voucherLines]);

  return {
    rankedVouchers,
    selectedVoucherEstimate,
    shopNames,
    vouchersLoading,
    vouchersError,
    reloadVouchers,
  };
}
