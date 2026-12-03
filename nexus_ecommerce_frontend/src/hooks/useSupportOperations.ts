import { useEffect, useState } from "react";
import {
  getSupportEventLog,
  listSupportEventLogs,
  listSupportShipmentEvents,
  listSupportShipments,
} from "../api/supportOperationsApi";
import type {
  EventLogDetail,
  EventLogPage,
  EventLogQuery,
  Shipment,
  ShipmentEvent,
} from "../types/supportOperationsType";

export function useSupportShipments() {
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [events, setEvents] = useState<ShipmentEvent[]>([]);
  const [selected, setSelected] = useState<Shipment | null>(null);
  const [orderId, setOrderId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listSupportShipments(orderId.trim() || undefined)
      .then((result) => active && setShipments(result))
      .catch((reason: Error) => active && setError(reason))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [orderId, refreshKey]);
  const loadEvents = (shipmentId: string) => {
    setEvents([]);
    return listSupportShipmentEvents(shipmentId).then(setEvents);
  };
  const select = (shipment: Shipment) => {
    setSelected(shipment);
    loadEvents(shipment.id).catch((reason: Error) => setError(reason));
  };
  return {
    shipments,
    events,
    selected,
    setSelected,
    orderId,
    setOrderId,
    loading,
    error,
    select,
    loadEvents,
    refresh: () => setRefreshKey((value) => value + 1),
  };
}

const initialLogQuery: EventLogQuery = {
  page: 1,
  limit: 10,
  sortBy: "createdAt",
  sortOrder: "DESC",
};
export function useSupportEventLogs() {
  const [query, setQuery] = useState(initialLogQuery);
  const [data, setData] = useState<EventLogPage | null>(null);
  const [selected, setSelected] = useState<EventLogDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listSupportEventLogs(query)
      .then((result) => active && setData(result))
      .catch((reason: Error) => active && setError(reason))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [query, refreshKey]);
  const select = (id: string) => {
    setSelected(null);
    setDetailLoading(true);
    getSupportEventLog(id)
      .then(setSelected)
      .catch((reason: Error) => setError(reason))
      .finally(() => setDetailLoading(false));
  };
  return {
    query,
    setQuery,
    data,
    selected,
    setSelected,
    loading,
    detailLoading,
    error,
    select,
    refresh: () => setRefreshKey((value) => value + 1),
  };
}
