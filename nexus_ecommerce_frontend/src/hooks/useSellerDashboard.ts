import { useEffect, useState } from "react";
import {
  getSellerDashboardLowStock,
  getSellerDashboardRecentOrders,
  getSellerDashboardSales,
  getSellerDashboardSummary,
  getSellerDashboardTopProducts,
} from "../api/sellerDashboardApi";
import type {
  SellerLowStock,
  SellerRecentOrders,
  SellerReportSummary,
  SellerSalesReport,
  SellerTopProducts,
} from "../types/sellerReportType";

export type SellerDashboardData = {
  summary: SellerReportSummary;
  sales: SellerSalesReport;
  topProducts: SellerTopProducts;
  recentOrders: SellerRecentOrders;
  lowStock: SellerLowStock;
};

export function useSellerDashboard() {
  const [data, setData] = useState<SellerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      getSellerDashboardSummary(),
      getSellerDashboardSales(),
      getSellerDashboardTopProducts(),
      getSellerDashboardRecentOrders(),
      getSellerDashboardLowStock(),
    ])
      .then(([summary, sales, topProducts, recentOrders, lowStock]) => {
        setData({ summary, sales, topProducts, recentOrders, lowStock });
      })
      .catch((requestError) => {
        setError(requestError);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  return { data, loading, error };
}
