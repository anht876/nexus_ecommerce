import type { AxiosResponse } from "axios";
import { commerceClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  SellerInventoryPage,
  SellerInventoryQuery,
} from "../types/sellerInventoryType";

function unwrap<T>(response: AxiosResponse<ApiEnvelope<T> | T>): T {
  const body = response.data;
  if (typeof body === "object" && body !== null && "data" in body) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}

export function listSellerInventory(
  query: SellerInventoryQuery,
): Promise<SellerInventoryPage> {
  return commerceClient
    .get<ApiEnvelope<SellerInventoryPage> | SellerInventoryPage>(
      "/seller/inventory",
      { params: query },
    )
    .then(unwrap);
}
