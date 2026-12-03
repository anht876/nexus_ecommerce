import type { AxiosResponse } from "axios";
import type { ApiEnvelope } from "../types/apiType";
import type {
  ActiveWarehouse,
  InventoryIntakeRequest,
} from "../types/inventoryIntakeType";
import { commerceClient } from "./axiosConfig";
import { listSellerProducts } from "./sellerProductApi";

function unwrap<T>(response: AxiosResponse<ApiEnvelope<T> | T>): T {
  const body = response.data;
  if (typeof body === "object" && body !== null && "data" in body) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}

export function listSellerIntakeRequests(): Promise<InventoryIntakeRequest[]> {
  return commerceClient
    .get<ApiEnvelope<InventoryIntakeRequest[]> | InventoryIntakeRequest[]>(
      "/seller/inventory/intake-requests",
    )
    .then(unwrap);
}

export function createSellerIntakeRequest(payload: {
  skuId: string;
  warehouseId: string;
  quantity: number;
  reason: string;
}) {
  return commerceClient.post("/seller/inventory/intake-requests", payload);
}

export function listIntakeCatalogData() {
  return Promise.all([
    listSellerProducts({ page: 1, limit: 100 }),
    commerceClient
      .get<ApiEnvelope<ActiveWarehouse[]> | ActiveWarehouse[]>(
        "/seller/inventory/intake-requests/warehouses",
      )
      .then(unwrap),
  ]);
}

export function listAdminIntakeRequests(): Promise<InventoryIntakeRequest[]> {
  return commerceClient
    .get<ApiEnvelope<InventoryIntakeRequest[]> | InventoryIntakeRequest[]>(
      "/admin/inventory/intake-requests",
      { params: { status: "PENDING" } },
    )
    .then(unwrap);
}

export function receiveAdminIntakeRequest(
  id: string,
  payload: { quantity: number; reason?: string },
) {
  return commerceClient.post(
    `/admin/inventory/intake-requests/${encodeURIComponent(id)}/receive`,
    payload,
  );
}

export function rejectAdminIntakeRequest(id: string, reason: string) {
  return commerceClient.post(
    `/admin/inventory/intake-requests/${encodeURIComponent(id)}/reject`,
    { reason },
  );
}
