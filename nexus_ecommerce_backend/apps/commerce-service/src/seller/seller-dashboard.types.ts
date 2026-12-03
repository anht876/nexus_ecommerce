export interface SellerDashboardSku {
  skuId: string;
  skuCode: string;
  productId: string;
  productName: string;
  active: boolean;
}

export interface SellerDashboardBalance {
  sku_id: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string | null;
  total_qty: string;
  available_qty: string;
  reserved_qty: string;
  unavailable_qty: string;
}
