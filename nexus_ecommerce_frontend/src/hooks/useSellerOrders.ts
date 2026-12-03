import { useCallback, useEffect, useState } from "react";
import {
  getSellerOrderStatistics,
  listSellerOrders,
} from "../api/sellerOrderApi";
import type {
  SellerOrderPage,
  SellerOrderQuery,
  SellerOrderStatistics,
} from "../types/sellerOrderType";
export function useSellerOrders(query: SellerOrderQuery) {
  const [data, setData] = useState<SellerOrderPage | null>(null);
  const [statistics, setStatistics] = useState<SellerOrderStatistics | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const refetch = useCallback(() => setRefreshKey((k) => k + 1), []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([listSellerOrders(query), getSellerOrderStatistics()])
      .then(([orders, stats]) => {
        if (active) {
          setData(orders);
          setStatistics(stats);
        }
      })
      .catch((reason) => {
        if (active) setError(reason);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    query.status,
    query.paymentStatus,
    query.orderNumber,
    query.startDate,
    query.endDate,
    query.page,
    query.limit,
    refreshKey,
  ]);
  return { data, statistics, loading, error, refetch };
}
