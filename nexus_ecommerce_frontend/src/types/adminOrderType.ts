export type AdminOrderStatus =
  | "PENDING_PAYMENT"
  | "CANCELLATION_PENDING"
  | "PAID"
  | "PROCESSING"
  | "SHIPPED"
  | "COMPLETED"
  | "CANCELLED"
  | "PARTIALLY_REFUNDED"
  | "REFUNDED";

export type AdminPaymentStatus =
  "UNPAID" | "PENDING" | "PAID" | "FAILED" | "PARTIALLY_REFUNDED" | "REFUNDED";

export type AdminOrder = {
  id: string;
  orderNumber: string;
  buyerName: string;
  buyerEmail: string;
  sellerNames: string[];
  status: AdminOrderStatus;
  paymentStatus: AdminPaymentStatus;
  totalAmount: number;
  currencyCode: "VND";
  createdAt: string;
  updatedAt: string;
  items: Array<{
    id: string;
    productName: string;
    skuCode: string;
    sellerName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  shippingAddress: string;
  statusHistory: Array<{
    status: AdminOrderStatus;
    occurredAt: string;
    note: string;
  }>;
};

export type AdminOrderListItem = {
  id: string;
  orderNumber: string;
  buyerUserId: string;
  buyerName?: string;
  status: AdminOrderStatus;
  paymentStatus: AdminPaymentStatus;
  currencyCode: string;
  totalAmount: string;
  createdAt: string;
  updatedAt: string;
  sellerIds: string[];
  itemCount: number;
  shippingAddress?: Record<string, unknown> | null;
};

export type AdminOrderItem = {
  id: string;
  productId: string | null;
  sellerId: string | null;
  skuId: string;
  productSnapshot: Record<string, unknown>;
  quantity: number;
  unitPriceAmount: string;
  lineTotalAmount: string;
};

export type AdminOrderDetail = AdminOrderListItem & {
  subtotalAmount: string;
  discountAmount: string;
  shippingAmount: string;
  taxAmount: string;
  pricingSnapshot: Record<string, unknown> | null;
  items: AdminOrderItem[];
  statusHistory: Array<{
    previousStatus: AdminOrderStatus | null;
    newStatus: AdminOrderStatus;
    reasonCode: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
  payments: Array<{
    id: string;
    provider: string;
    providerPaymentId: string | null;
    status: string;
    amount: string;
    currencyCode: string;
    paymentMethod: string | null;
    createdAt: string;
  }>;
  refunds: Array<{
    id: string;
    status: string;
    amount: string;
    currencyCode: string;
    reasonCode: string;
    refundChannel: "PROVIDER" | "WALLET";
    providerRefundId: string | null;
    reconciliationRequired: boolean;
    createdAt: string;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    status: string;
    totalAmount: string;
    currencyCode: string;
    issuedAt: string | null;
    createdAt: string;
  }>;
};

export type AdminOrderPage = {
  items: AdminOrderListItem[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

export type AdminOrderFilters = {
  search: string;
  status: "ALL" | AdminOrderStatus;
  paymentStatus: "ALL" | AdminPaymentStatus;
  dateRange: "ALL" | "7D" | "30D";
  page: number;
  limit: number;
};
