export interface DemoAuction {
  id: string;
  code: string;
  name: string;
  category: string;
  seller: string;
  sellerId: string;
  image: string;
  currentBid: number;
  startingBid: number;
  increment: number;
  bidCount: number;
  secondsLeft: number;
  status: "active" | "upcoming" | "ended" | "cancelled" | "failed";
  description: string;
  appraisal: string;
  unboxing: string;
}

export type AuctionTab = "appraisal" | "seller" | "protection";

export interface AuctionBid {
  name: string;
  amount: number;
  at: string;
}

export type VoucherKind = "PERCENT" | "FIXED" | "FREESHIP";
export type VoucherScope = "PLATFORM" | "SHOP";

export interface Voucher {
  id: string;
  code: string;
  title: string;
  kind: VoucherKind;
  scope: VoucherScope;
  /** Mã cửa hàng (trùng `CartSeller.id`) với mã phạm vi SHOP. */
  shopId?: string;
  shopName?: string;
  discountValue: number;
  maxDiscount?: number;
  minOrderValue: number;
  startsAt: string;
  endsAt: string;
  conditions: string[];
}

export type VoucherStatus = "UPCOMING" | "ACTIVE" | "EXPIRING" | "EXPIRED";

export type VoucherIneligibleReason =
  | "NOT_STARTED"
  | "EXPIRED"
  | "NO_SELECTION"
  | "OTHER_SHOP"
  | "MIN_ORDER"
  | "FREESHIP_AT_CHECKOUT";

/** Ước tính giảm giá phía FE; số tiền chính thức do BE trả về khi tạo báo giá. */
export interface VoucherEstimate {
  eligible: boolean;
  discount: number;
  eligibleSubtotal: number;
  reason?: VoucherIneligibleReason;
  /** Số tiền còn thiếu để đạt đơn tối thiểu (khi reason = MIN_ORDER). */
  missingAmount?: number;
}

export interface CartSeller {
  id: string;
  name: string;
}

export interface CartWarehouse {
  id: string;
  name: string;
}

/** Tồn kho khả dụng; `null` khi hệ thống chưa cung cấp số liệu cho sản phẩm này. */
export type AvailableStock = number | null;

export type CartLineUnavailableReason =
  "SKU_NOT_FOUND" | "PRODUCT_NOT_ACTIVE" | "SKU_INACTIVE";

export interface CartLine {
  id: string;
  skuId: string;
  productId?: string;
  productName: string;
  variantLabel?: string;
  imageUrl?: string;
  /** Giá đã lưu khi thêm vào giỏ. */
  unitPrice: number;
  originalPrice: number;
  /** Giá hiện tại trên trang sản phẩm; `null` khi chưa đọc được. */
  livePrice: AvailableStock;
  quantity: number;
  availableStock: AvailableStock;
  /** Còn bán hay không; `null` khi chưa kiểm tra được. */
  sellable: boolean | null;
  unavailableReason: CartLineUnavailableReason | null;
  seller: CartSeller;
  warehouse?: CartWarehouse;
}

export interface Cart {
  id: string;
  lines: CartLine[];
}

export interface CommerceErrorOptions {
  code?: string;
  status?: number;
  details?: Record<string, unknown>;
}

export type CommerceApiError = Error & CommerceErrorOptions;

export type CommerceMode = "mock" | "live";

/**
 * Ảnh chụp sản phẩm do máy chủ lưu kèm từng dòng giỏ hàng.
 * Các khóa phản ánh đúng dữ liệu máy chủ đang trả về; phần còn lại
 * được bổ sung từ thông tin sản phẩm công khai.
 */
export interface CommerceProductSnapshot {
  productId?: unknown;
  shopId?: unknown;
  name?: unknown;
  skuAttributes?: unknown;
  /** Chưa được cung cấp hiện nay; giữ sẵn để dùng khi máy chủ bổ sung. */
  availableStock?: unknown;
}

export interface CommerceCartItem {
  id: string;
  skuId: string;
  quantity: number;
  lastSeenPrice?: {
    amount: string;
    currency: string;
    product: CommerceProductSnapshot;
  };
}

export interface CommerceCartResult {
  cartId: string;
  ownerType: "USER" | "GUEST";
  status: string;
  items: CommerceCartItem[];
  guestCartToken?: string;
}

export type CartState = {
  status: "idle" | "loading" | "ready" | "error";
  cart: Cart | null;
  error: string;
  selected: ReadonlySet<string>;
  pending: ReadonlySet<string>;
  notices: Readonly<Record<string, string>>;
};

export interface CartGroup {
  key: string;
  seller: CartSeller;
  warehouse?: CartWarehouse;
  lines: CartLine[];
}

export interface CartTotals {
  selectedCount: number;
  selectedQuantity: number;
  subtotal: number;
  savings: number;
  total: number;
}
