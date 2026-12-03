import { useEffect, useState } from "react";
import {
  getSupportOrder,
  listSupportOrders,
} from "../api/supportOperationsApi";
import type {
  AdminOrderDetail,
  AdminOrderFilters,
  AdminOrderPage,
} from "../types/adminOrderType";

const initialFilters: AdminOrderFilters = {
  search: "",
  status: "ALL",
  paymentStatus: "ALL",
  dateRange: "ALL",
  page: 1,
  limit: 10,
};

export type SupportOrdersState = ReturnType<typeof useSupportOrders>;

export function useSupportOrders() {
  const [filters, setFilters] = useState(initialFilters);
  const [data, setData] = useState<AdminOrderPage | null>(null);
  const [selected, setSelected] = useState<AdminOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listSupportOrders(filters)
      .then((result) => active && setData(result))
      .catch((reason: Error) => active && setError(reason))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [filters, refreshKey]);

  const selectOrder = (orderId: string) => {
    setDetailLoading(true);
    setSelected(null);
    getSupportOrder(orderId)
      .then(setSelected)
      .catch((reason: Error) => setError(reason))
      .finally(() => setDetailLoading(false));
  };

  const updateFilters = (patch: Partial<AdminOrderFilters>) => {
    setFilters((current) => ({ ...current, ...patch, page: patch.page ?? 1 }));
  };

  return {
    filters,
    data,
    selected,
    setSelected,
    loading,
    detailLoading,
    error,
    updateFilters,
    selectOrder,
    refresh: () => setRefreshKey((current) => current + 1),
  };
}
