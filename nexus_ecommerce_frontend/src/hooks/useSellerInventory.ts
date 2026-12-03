import { useCallback, useEffect, useState } from "react";
import { listSellerInventory } from "../api/sellerInventoryApi";
import type {
  SellerInventoryPage,
  SellerInventoryQuery,
} from "../types/sellerInventoryType";

export function useSellerInventory(query: SellerInventoryQuery) {
  const [data, setData] = useState<SellerInventoryPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const refetch = useCallback(() => setRefreshKey((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listSellerInventory(query)
      .then((result) => {
        if (active) setData(result);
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
  }, [query.search, query.page, query.limit, refreshKey]);

  return { data, loading, error, refetch };
}
