export type AdminReportRange = "7D" | "14D" | "30D";
export type AdminReportDimension = "OVERALL" | "SHOP" | "CATEGORY";
export type AdminReportStatus =
  "ALL" | "PAID" | "PENDING_PAYMENT" | "CANCELLED" | "REFUNDED";

export type AdminReportFilters = {
  range: AdminReportRange;
  dimension: AdminReportDimension;
  dimensionValue: string;
  status: AdminReportStatus;
};

export type AdminOverviewResponse = {
  dateRange: {
    fromDate: string;
    toDate: string;
    timezone: string;
    currency: string;
  };
  filters: {
    dimensionType: AdminReportDimension;
    dimensionValue: string;
    status: AdminReportStatus;
  };
  metrics: {
    gmvAmount: string;
    paidAmount: string;
    refundedAmount: string;
    netRevenueAmount: string;
    orderCount: number;
    orderStatusCounts: Record<string, number>;
    payments: {
      successCount: number;
      failedCount: number;
      failedAmount: string;
    };
    refunds: {
      count: number;
      amount: string;
    };
    users: {
      newUsersCount: number;
      activeUsersCount: number;
    };
    products: {
      activeProductsCount: number;
    };
    auctions: {
      auctionCount: number;
      bidCount: number;
      bidVolumeAmount: string;
      highestBidAmount: string;
    };
    deliveries: {
      deliveryCount: number;
      deliveryStatusCounts: Record<string, number>;
    };
  };
  numericPrecision: {
    mode: string;
    floatingPointErrorProtected: boolean;
  };
};

export type AdminDailyReportRow = {
  metricDate: string;
  timezone: string;
  dimensionType: AdminReportDimension;
  dimensionValue: string;
  gmvAmount: string;
  paidAmount: string;
  refundedAmount: string;
  netRevenueAmount: string;
  orderCount: number;
  orderStatusCounts: Record<string, number>;
  successfulPaymentCount: number;
  failedPaymentCount: number;
  refundCount: number;
  newUsersCount: number;
  activeUsersCount: number;
  activeProductsCount: number;
  auctionCount: number;
  bidCount: number;
  deliveryCount: number;
  version: number;
};

export type AdminDailyResponse = {
  data: AdminDailyReportRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type AdminReportEvent = {
  eventId: string;
  eventType: string;
  aggregateId: string;
  occurredAt: string;
  processedAt: string;
  payload: Record<string, unknown> | null;
};

export type AdminEventsResponse = {
  data: AdminReportEvent[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type AdminReportKpi = {
  id: "gmv" | "orders" | "netRevenue" | "refunds";
  label: string;
  value: string;
  change: string;
  positive: boolean;
  description: string;
};

export type AdminOrderStatusRow = {
  label: string;
  count: number;
  tone: "indigo" | "amber" | "emerald" | "rose";
};

export type AdminReportData = {
  overview: AdminOverviewResponse | null;
  daily: AdminDailyReportRow[];
  events: AdminReportEvent[];
  kpis: AdminReportKpi[];
  statuses: AdminOrderStatusRow[];
  updatedAt: string;
};
