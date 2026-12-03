import type { AxiosResponse } from "axios";
import { commerceClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  AdminInventoryBalance,
  AdminInventoryAdjustmentInput,
  AdminInventoryMovement,
  AdminInventorySkuOption,
  AdminInventoryWarehouseOption,
} from "../types/adminInventoryType";

type BalanceQuery = {
  search?: string;
  warehouseId?: string;
  hasReserved?: "true";
  page: number;
  limit: number;
};

type BalanceResponse = {
  items: Array<{
    id: string;
    sku_id: string;
    warehouse_id: string;
    total_qty: string;
    available_qty: string;
    reserved_qty: string;
    unavailable_qty: string;
    version: string;
    updated_at: string;
  }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

type MovementResponse = {
  items: Array<{
    id: string;
    sku_id: string;
    warehouse_id: string;
    movement_type: string;
    quantity: string;
    before_qty: Record<string, string | number>;
    after_qty: Record<string, string | number>;
    reference_type: string | null;
    reference_id: string | null;
    reason: string | null;
    created_by: string | null;
    created_at: string;
  }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

function unwrap<T>(response: AxiosResponse<ApiEnvelope<T> | T>): T {
  const body = response.data;
  if (typeof body === "object" && body !== null && "data" in body) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}

function mapBalance(
  row: BalanceResponse["items"][number],
): AdminInventoryBalance {
  return {
    id: row.id,
    skuId: row.sku_id,
    warehouseId: row.warehouse_id,
    totalQty: row.total_qty,
    availableQty: row.available_qty,
    reservedQty: row.reserved_qty,
    unavailableQty: row.unavailable_qty,
    version: row.version,
    updatedAt: row.updated_at,
  };
}

function mapMovement(
  row: MovementResponse["items"][number],
): AdminInventoryMovement {
  return {
    id: row.id,
    skuId: row.sku_id,
    warehouseId: row.warehouse_id,
    movementType: row.movement_type,
    quantity: row.quantity,
    beforeQty: row.before_qty,
    afterQty: row.after_qty,
    referenceType: row.reference_type,
    referenceId: row.reference_id,
    reason: row.reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listAdminInventorySkus(search?: string) {
  const response = await commerceClient.get<
    ApiEnvelope<AdminInventorySkuOption[]> | AdminInventorySkuOption[]
  >("/skus/lookup", { params: { search: search || undefined } });
  return unwrap(response).filter((sku) => UUID_V4.test(sku.skuId));
}

export async function listAdminInventoryWarehouses(search?: string) {
  const response = await commerceClient.get<
    | ApiEnvelope<AdminInventoryWarehouseOption[]>
    | AdminInventoryWarehouseOption[]
  >("/inventory/warehouses", { params: { search: search || undefined } });
  return unwrap(response);
}

export async function listAdminInventoryBalances(query: BalanceQuery) {
  const response = await commerceClient.get<
    ApiEnvelope<BalanceResponse> | BalanceResponse
  >("/inventory/balances", { params: query });
  const result = unwrap(response);
  return { ...result, items: result.items.map(mapBalance) };
}

export async function listAdminInventoryMovements(query: {
  skuId?: string;
  warehouseId?: string;
  page: number;
  limit: number;
}) {
  const response = await commerceClient.get<
    ApiEnvelope<MovementResponse> | MovementResponse
  >("/inventory/movements", { params: query });
  const result = unwrap(response);
  return { ...result, items: result.items.map(mapMovement) };
}

export async function adjustAdminInventory(
  input: AdminInventoryAdjustmentInput,
) {
  const response = await commerceClient.post(
    "/admin/inventory/adjustments",
    input,
  );
  return unwrap(response);
}
