export type IntakeRequestStatus = "PENDING" | "RECEIVED" | "REJECTED";

export type InventoryIntakeRequest = {
  id: string;
  seller_id: string;
  sku_id: string;
  warehouse_id: string;
  requested_qty: string;
  received_qty: string | null;
  reason: string;
  admin_reason: string | null;
  status: IntakeRequestStatus;
  created_at: string;
  reviewed_at: string | null;
  warehouse_code: string;
  warehouse_name: string | null;
};

export type ActiveWarehouse = {
  warehouseId: string;
  code: string;
  name: string | null;
  isDefault: boolean;
};
