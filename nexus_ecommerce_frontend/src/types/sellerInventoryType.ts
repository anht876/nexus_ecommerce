export type SellerInventoryItem = {
  skuId: string;
  skuCode: string;
  productId: string;
  productName: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string | null;
  totalQty: string;
  availableQty: string;
  reservedQty: string;
  unavailableQty: string;
};

export type SellerInventoryPage = {
  sellerId: string;
  items: SellerInventoryItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type SellerInventoryQuery = {
  search?: string;
  page: number;
  limit: number;
};
