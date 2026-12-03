export type AdminInventoryAdjustmentOperation =
  "INTAKE" | "RETURN" | "DAMAGE" | "REPAIR" | "WRITE_OFF";

export type AdminInventoryAdjustmentInput = {
  skuId: string;
  warehouseId: string;
  operation: AdminInventoryAdjustmentOperation;
  quantity: number;
  reason: string;
  referenceType?: "MANUAL" | "ORDER";
  referenceId?: string;
};

export type AdminInventoryBalance = {
  id: string;
  skuId: string;
  skuCode?: string;
  productName?: string;
  warehouseId: string;
  warehouseCode?: string;
  warehouseName?: string;
  totalQty: string;
  availableQty: string;
  reservedQty: string;
  unavailableQty: string;
  version: string;
  updatedAt: string;
};

export type AdminInventoryMovement = {
  id: string;
  skuId: string;
  skuCode?: string;
  productName?: string;
  warehouseId: string;
  warehouseCode?: string;
  warehouseName?: string;
  movementType: string;
  quantity: string;
  beforeQty: Record<string, string | number>;
  afterQty: Record<string, string | number>;
  referenceType: string | null;
  referenceId: string | null;
  reason: string | null;
  createdBy: string | null;
  createdAt: string;
};

export type AdminInventorySkuOption = {
  /** Catalog product_skus.id; adjustment API requires this UUID. */
  skuId: string;
  skuCode: string;
  productId: string;
  productName: string;
  active: boolean;
};

export type AdminInventoryWarehouseOption = {
  warehouseId: string;
  code: string;
  name: string | null;
  isDefault: boolean;
};

export type AdminInventoryFilters = {
  search: string;
  warehouseId: string;
  hasReserved: boolean;
};
