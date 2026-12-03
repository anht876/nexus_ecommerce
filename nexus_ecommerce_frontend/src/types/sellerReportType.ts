export type SellerReportSummary = {
  sellerId: string;
  currency: string;
  summary: {
    totalSales: string;
    totalOrders: number;
    pendingOrders: number;
    shippingOrders: number;
    refundedAmount: string;
  };
};

export type SellerDashboardRecentOrder = {
  code: string;
  buyer: string;
  amount: string;
  status: string;
  placedAt: string;
};

export type SellerDashboardProduct = {
  name: string;
  sku: string;
  sold: number;
  revenue: string;
  stock: number;
};

export type SellerDashboardLowStock = {
  productName: string;
  sku: string;
  stock: number;
};
export type SellerSalesPoint = {
  date: string;
  salesAmount: string;
  orderCount: number;
  refundedAmount: string;
};
export type SellerSalesReport = {
  sellerId: string;
  timeSeries: SellerSalesPoint[];
};
export type SellerOrdersMetrics = {
  sellerId: string;
  metrics: {
    statusBreakdown: Record<string, number>;
    totalOrders: number;
    successfulPayments: number;
    failedPayments: number;
  };
};
export type SellerTopProducts = {
  sellerId: string;
  topProducts: SellerDashboardProduct[];
};

export type SellerRecentOrders = {
  sellerId: string;
  recentOrders: SellerDashboardRecentOrder[];
};

export type SellerLowStock = {
  sellerId: string;
  lowStock: SellerDashboardLowStock[];
};
export type SellerAuctionPerformance = {
  sellerId: string;
  performance: {
    successfulAuctions: number;
    failedAuctions: number;
    auctionGmv: string;
  };
};
