export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "PROCESSING"
  | "SHIPPING"
  | "DELIVERED"
  | "CANCELLED"
  | "REFUND_PENDING"
  | "REFUNDED";

export type PaymentStatus =
  "UNPAID" | "PAID" | "REFUND_PENDING" | "REFUNDED" | "CANCELLED";

export type OrderStatusFilter = "ALL" | OrderStatus | "REFUND_GROUP";

export type OrderTimeRange =
  "ALL" | "LAST_30_DAYS" | "LAST_3_MONTHS" | "THIS_YEAR";

export type OrderSortOption =
  "NEWEST" | "OLDEST" | "AMOUNT_DESC" | "AMOUNT_ASC";

export interface OrderItem {
  id: string;
  productName: string;
  sku?: string;
  variant?: string;
  imageUrl: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  sellerName: string;
}

export interface ShippingAddress {
  recipientName: string;
  phone: string;
  addressLine: string;
  ward?: string;
  district?: string;
  city: string;
}

export interface OrderStatusHistoryEntry {
  status: string;
  label: string;
  timestamp: string;
  description?: string;
}

export interface ShippingTrackingMilestone {
  id: string;
  label: string;
  timestamp?: string;
  location?: string;
  description?: string;
  state: "completed" | "current" | "upcoming";
}

export interface OrderRefundInfo {
  amount: number;
  status: "REFUND_PENDING" | "REFUNDED";
  statusLabel: string;
  requestedAt: string;
  completedAt?: string;
  method: string;
  reason?: string;
}

export interface SellerRatingInfo {
  rating: number;
  comment?: string;
  submittedAt: string;
}

export interface BuyerOrderSummary {
  id: string;
  orderCode: string;
  createdAt: string;
  updatedAt: string;
  paymentDeadline: string | null;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: string;
  paymentLabel: string;
  shippingFee: number;
  itemCount: number;
  totalAmount: number;
  thumbnailUrl: string;
  sellerName: string;
  firstProductName: string;
  previewItems: Array<{
    id: string;
    productName: string;
    variant?: string;
    imageUrl: string;
    quantity: number;
    unitPrice: number;
  }>;
  eligibleForCancellation: boolean;
  eligibleForRating: boolean;
  hasRatedSeller: boolean;
  isAuctionOrder?: boolean;
}

export interface BuyerOrderDetail extends BuyerOrderSummary {
  items: OrderItem[];
  subtotal: number;
  discountAmount: number;
  voucherCode?: string;
  shippingAddress: ShippingAddress;
  trackingCode?: string;
  shippingMethod?: string;
  shippingStatusLabel?: string;
  shippingMilestones?: ShippingTrackingMilestone[];
  statusHistory: OrderStatusHistoryEntry[];
  refund?: OrderRefundInfo;
  buyerNote?: string;
  cancellationReason?: string;
  sellerRating?: SellerRatingInfo;
}

export interface OrderFilterState {
  status: OrderStatusFilter;
  searchQuery: string;
  timeRange: OrderTimeRange;
  sortBy: OrderSortOption;
}

export interface OrderServiceContract {
  getOrders: () => Promise<BuyerOrderSummary[]>;
  getOrderById: (orderId: string) => Promise<BuyerOrderDetail | null>;
  cancelOrder: (orderId: string, reason: string) => Promise<void>;
  completePayment: (
    orderId: string,
    paymentMethod?: string,
  ) => Promise<BuyerOrderDetail>;
  submitRating: (
    orderId: string,
    rating: number,
    comment?: string,
  ) => Promise<BuyerOrderDetail>;
}
