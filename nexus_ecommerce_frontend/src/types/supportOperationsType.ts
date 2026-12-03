import type { AdminOrderDetail, AdminOrderPage } from "./adminOrderType";

export type { AdminOrderDetail, AdminOrderPage };

export type Shipment = {
  id: string;
  orderId: string;
  warehouseId: string;
  warehouseCode?: string;
  carrier: string;
  serviceType: string;
  shippingFee: string | number;
  currencyCode: string;
  trackingNumber: string | null;
  providerReference: string | null;
  status: string;
  addressSnapshot: Record<string, unknown>;
  requestedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ShipmentEvent = {
  id: string;
  carrierEventId: string | null;
  externalStatus: string;
  internalStatus: string;
  occurredAt: string | null;
  receivedAt: string;
};

export type ShipmentCreateInput = {
  orderId: string;
  warehouseId: string;
  carrier: string;
  serviceType?: string;
  shippingFee: number;
  address: Record<string, unknown>;
  parcel: Record<string, unknown>;
};

export type EventLogDetail = {
  id: string;
  action: "PUBLISH" | "RECEIVE";
  eventType: string;
  eventId: string;
  traceId: string | null;
  operator: string;
  message: Record<string, unknown>;
  createdAt: string;
};

export type EventLogQuery = {
  search?: string;
  eventType?: string;
  action?: "PUBLISH" | "RECEIVE";
  traceId?: string;
  page: number;
  limit: number;
  sortBy: "createdAt";
  sortOrder: "DESC";
};

export type EventLogPage = {
  items: EventLogDetail[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  empty: boolean;
  message?: "No Data";
};
