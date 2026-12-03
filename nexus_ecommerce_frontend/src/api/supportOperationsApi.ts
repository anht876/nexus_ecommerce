import type { AxiosResponse } from "axios";
import { commerceClient, operationsClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  AdminOrderDetail,
  AdminOrderFilters,
  AdminOrderPage,
} from "../types/adminOrderType";
import type {
  EventLogDetail,
  EventLogPage,
  EventLogQuery,
  Shipment,
  ShipmentCreateInput,
  ShipmentEvent,
} from "../types/supportOperationsType";

function unwrap<T>(response: AxiosResponse<ApiEnvelope<T> | T>): T {
  const body = response.data;
  if (typeof body === "object" && body !== null && "data" in body) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}

export function listSupportOrders(
  filters: AdminOrderFilters,
): Promise<AdminOrderPage> {
  const params: Record<string, string | number> = {
    page: filters.page,
    limit: filters.limit,
  };
  if (filters.status !== "ALL" && filters.status !== "CANCELLATION_PENDING") {
    params.status = filters.status;
  }
  if (filters.paymentStatus !== "ALL")
    params.paymentStatus = filters.paymentStatus;
  if (filters.search.trim()) params.orderNumber = filters.search.trim();
  if (filters.dateRange !== "ALL") {
    const end = new Date();
    const start = new Date(end);
    start.setDate(end.getDate() - (filters.dateRange === "7D" ? 6 : 29));
    params.startDate = start.toISOString();
    params.endDate = end.toISOString();
  }
  return commerceClient
    .get<ApiEnvelope<AdminOrderPage> | AdminOrderPage>("/admin/orders", {
      params,
    })
    .then(unwrap);
}

export function getSupportOrder(orderId: string): Promise<AdminOrderDetail> {
  return commerceClient
    .get<ApiEnvelope<AdminOrderDetail> | AdminOrderDetail>(
      `/admin/orders/${encodeURIComponent(orderId)}`,
    )
    .then(unwrap);
}

export function cancelSupportOrder(orderId: string): Promise<unknown> {
  return commerceClient
    .post<ApiEnvelope<unknown> | unknown>(
      `/admin/orders/${encodeURIComponent(orderId)}/cancel`,
      undefined,
      { headers: { "Idempotency-Key": crypto.randomUUID() } },
    )
    .then(unwrap);
}

export function refundSupportOrder(
  orderId: string,
  payload: { reasonCode: string; reason?: string; amount?: string },
): Promise<unknown> {
  return commerceClient
    .post<ApiEnvelope<unknown> | unknown>(
      `/admin/orders/${encodeURIComponent(orderId)}/refunds`,
      payload,
      { headers: { "Idempotency-Key": crypto.randomUUID() } },
    )
    .then(unwrap);
}

export function listSupportShipments(orderId?: string): Promise<Shipment[]> {
  return operationsClient
    .get<ApiEnvelope<Shipment[]> | Shipment[]>("/shipments", {
      params: { orderId: orderId || undefined },
    })
    .then(unwrap);
}

export function getSupportShipment(shipmentId: string): Promise<Shipment> {
  return operationsClient
    .get<ApiEnvelope<Shipment> | Shipment>(
      `/shipments/${encodeURIComponent(shipmentId)}`,
    )
    .then(unwrap);
}

export function listSupportShipmentEvents(
  shipmentId: string,
): Promise<ShipmentEvent[]> {
  return operationsClient
    .get<ApiEnvelope<ShipmentEvent[]> | ShipmentEvent[]>(
      `/shipments/${encodeURIComponent(shipmentId)}/events`,
    )
    .then(unwrap);
}

export function createSupportShipment(payload: ShipmentCreateInput) {
  return operationsClient
    .post<ApiEnvelope<Shipment> | Shipment>("/shipments", payload, {
      headers: { "Idempotency-Key": crypto.randomUUID() },
    })
    .then(unwrap);
}

export function updateSupportShipmentStatus(
  shipmentId: string,
  payload: { externalStatus: string; carrierEventId?: string },
) {
  return operationsClient
    .post<
      | ApiEnvelope<{ shipmentId: string; status: string }>
      | { shipmentId: string; status: string }
    >(`/shipments/${encodeURIComponent(shipmentId)}/status`, payload)
    .then(unwrap);
}

export function listSupportEventLogs(
  query: EventLogQuery,
): Promise<EventLogPage> {
  return operationsClient
    .get<ApiEnvelope<EventLogPage> | EventLogPage>("/event-logs", {
      params: {
        search: query.search,
        eventType: query.eventType,
        action: query.action,
        traceId: query.traceId,
        page: query.page,
        limit: query.limit,
        sortBy: query.sortBy,
        sortOrder: query.sortOrder,
      },
    })
    .then(unwrap);
}

export function getSupportEventLog(id: string): Promise<EventLogDetail> {
  return operationsClient
    .get<ApiEnvelope<EventLogDetail> | EventLogDetail>(
      `/event-logs/${encodeURIComponent(id)}`,
    )
    .then(unwrap);
}
