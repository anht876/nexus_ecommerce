import { useCallback, useEffect, useState } from "react";
import { getAdminOrder, listAdminOrders } from "../api/adminOrderApi";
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

export function useAdminOrders() {
  const [filters, setFilters] = useState(initialFilters);
  const [data, setData] = useState<AdminOrderPage | null>(null);
  const [selected, setSelected] = useState<AdminOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listAdminOrders(filters)
      .then((result) => active && setData(result))
      .catch((reason) => active && setError(reason))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [filters, refreshKey]);

  const updateFilters = useCallback((patch: Partial<AdminOrderFilters>) => {
    setFilters((current) => ({
      ...current,
      ...patch,
      page: patch.page ?? 1,
    }));
  }, []);

  const selectOrder = useCallback((orderId: string) => {
    setDetailLoading(true);
    setSelected(null);
    getAdminOrder(orderId)
      .then(setSelected)
      .finally(() => setDetailLoading(false));
  }, []);

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  return {
    data,
    selected,
    setSelected,
    loading,
    detailLoading,
    error,
    filters,
    updateFilters,
    selectOrder,
    refresh,
  };
}
