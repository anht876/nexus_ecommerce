import { useCallback, useEffect, useState } from "react";
import {
  listAdminInventoryBalances,
  listAdminInventoryMovements,
  listAdminInventorySkus,
  listAdminInventoryWarehouses,
} from "../api/adminInventoryApi";
import type {
  AdminInventoryBalance,
  AdminInventoryFilters,
  AdminInventoryMovement,
} from "../types/adminInventoryType";

const initialFilters: AdminInventoryFilters = {
  search: "",
  warehouseId: "ALL",
  hasReserved: false,
};

export function useAdminInventory() {
  const [filters, setFilters] = useState(initialFilters);
  const [balances, setBalances] = useState<AdminInventoryBalance[]>([]);
  const [movements, setMovements] = useState<AdminInventoryMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [skuOptions, setSkuOptions] = useState<
    Awaited<ReturnType<typeof listAdminInventorySkus>>
  >([]);
  const [warehouseOptions, setWarehouseOptions] = useState<
    Awaited<ReturnType<typeof listAdminInventoryWarehouses>>
  >([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      listAdminInventoryBalances({
        search: filters.search.trim() || undefined,
        warehouseId:
          filters.warehouseId === "ALL" ? undefined : filters.warehouseId,
        ...(filters.hasReserved ? { hasReserved: "true" as const } : {}),
        page: 1,
        limit: 100,
      }),
      listAdminInventoryMovements({ page: 1, limit: 20 }),
      listAdminInventorySkus(),
      listAdminInventoryWarehouses(),
    ])
      .then(([balanceResult, movementResult, skus, warehouses]) => {
        if (!active) return;
        setSkuOptions(skus);
        setWarehouseOptions(warehouses);
        const skuMap = new Map<string, (typeof skus)[number]>();
        skus.forEach((sku) => {
          skuMap.set(sku.skuId, sku);
          skuMap.set(sku.skuCode, sku);
        });
        const warehouseMap = new Map(
          warehouses.map((warehouse) => [warehouse.warehouseId, warehouse]),
        );
        setBalances(
          balanceResult.items.map((item) => {
            const sku = skuMap.get(item.skuId);
            return {
              ...item,
              skuId: sku?.skuId ?? item.skuId,
              skuCode: sku?.skuCode,
              productName: sku?.productName,
              warehouseCode: warehouseMap.get(item.warehouseId)?.code,
              warehouseName:
                warehouseMap.get(item.warehouseId)?.name ?? undefined,
            };
          }),
        );
        setMovements(
          movementResult.items.map((item) => {
            const sku = skuMap.get(item.skuId);
            return {
              ...item,
              skuId: sku?.skuId ?? item.skuId,
              skuCode: sku?.skuCode,
              productName: sku?.productName,
              warehouseCode: warehouseMap.get(item.warehouseId)?.code,
              warehouseName:
                warehouseMap.get(item.warehouseId)?.name ?? undefined,
            };
          }),
        );
      })
      .catch((reason) => active && setError(reason))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [filters, refreshKey]);

  const updateFilters = useCallback((patch: Partial<AdminInventoryFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
  }, []);
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  return {
    balances,
    movements,
    filters,
    loading,
    error,
    updateFilters,
    skuOptions,
    warehouseOptions,
    refresh,
  };
}
