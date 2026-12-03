export type SellerOrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "PROCESSING"
  | "SHIPPED"
  | "COMPLETED"
  | "CANCELLED"
  | "REFUNDED";
export type SellerPaymentStatus =
  "UNPAID" | "PENDING" | "PAID" | "FAILED" | "REFUNDED";
export type SellerOrderQuery = {
  status?: SellerOrderStatus;
  paymentStatus?: SellerPaymentStatus;
  orderNumber?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
};
export type SellerOrderListItem = {
  id: string;
  orderNumber: string;
  status: SellerOrderStatus;
  paymentStatus: SellerPaymentStatus;
  currencyCode: string;
  placedAt: string;
  recipientName: string;
  city: string;
  sellerSubtotalAmount: string;
  sellerItemCount: number;
};
export type SellerOrderPage = {
  items: SellerOrderListItem[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};
export type SellerOrderStatistics = {
  byStatus: Array<{
    status: SellerOrderStatus;
    count: number;
    totalAmount: string;
  }>;
  summary: { totalOrders: number; lifetimeRevenue: string };
};
export type SellerShippingAddress = {
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string | null;
  district: string;
  city: string;
  postalCode: string;
  countryCode: string;
};
export type SellerJsonValue =
  | string
  | number
  | boolean
  | null
  | SellerJsonValue[]
  | { [key: string]: SellerJsonValue };
export type SellerProductSnapshot = {
  productId: string;
  shopId?: string;
  name: string;
  skuAttributes: { [key: string]: SellerJsonValue };
};
export type SellerOrderItem = {
  id: string;
  skuId: string;
  productSnapshot: SellerProductSnapshot;
  quantity: number;
  unitPriceAmount: string;
  discountAmount: string;
  lineTotalAmount: string;
};
export type SellerOrderDetail = {
  id: string;
  orderNumber: string;
  status: SellerOrderStatus;
  paymentStatus: SellerPaymentStatus;
  currencyCode: string;
  placedAt: string;
  paymentDeadline: string | null;
  shippingAddress: SellerShippingAddress;
  sellerTotalAmount: string;
  items: SellerOrderItem[];
};
export type SellerPayment = {
  id: string;
  provider: string;
  status: string;
  amount: string;
  currencyCode: string;
  paymentMethod: string;
  createdAt: string;
};
export type SellerOrderPayments = {
  orderId: string;
  payments: SellerPayment[];
};
export type SellerInvoice = {
  id: string;
  invoiceNumber: string;
  status: string;
  totalAmount: string;
  currencyCode: string;
  issuedAt: string | null;
  createdAt: string;
};
export type SellerOrderInvoices = {
  orderId: string;
  invoices: SellerInvoice[];
};
