import type { BuyerOrderSummary } from "../types/orderType";

export function filterOrdersBySearch(
  orders: BuyerOrderSummary[],
  searchQuery: string,
): BuyerOrderSummary[] {
  const query = searchQuery.trim().toLowerCase();
  if (!query) return orders;

  return orders.filter(
    (order) =>
      order.orderCode.toLowerCase().includes(query) ||
      order.sellerName.toLowerCase().includes(query) ||
      order.firstProductName.toLowerCase().includes(query) ||
      order.previewItems.some((item) =>
        item.productName.toLowerCase().includes(query),
      ),
  );
}
