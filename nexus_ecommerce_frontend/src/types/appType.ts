import type { DirectBuyIntent } from "./checkoutType";

export type AuthView =
  | "home"
  | "login"
  | "register"
  | "forgot-password"
  | "verify-code"
  | "reset-password"
  | "profile"
  | "promotions"
  | "cart"
  | "checkout"
  | "success"
  | "payment-result"
  | "products"
  | "product-detail"
  | "auctions"
  | "auction-detail"
  | "reputation"
  | "orders"
  | "chat"
  | "admin-dashboard"
  | "admin-users"
  | "admin-reputation"
  | "admin-auctions"
  | "admin-orders"
  | "admin-inventory"
  | "admin-seller-applications"
  | "admin-roles"
  | "admin-categories"
  | "seller-dashboard"
  | "seller-products"
  | "seller-inventory"
  | "seller-orders"
  | "seller-auctions"
  | "seller-reputation"
  | "seller-notifications"
  | "seller-notification-preferences"
  | "support-users"
  | "support-reputation"
  | "support-sellers"
  | "support-orders"
  | "support-shipping"
  | "support-event-logs"
  | "support-profile"
  | "support-health";

export interface UserSession {
  email: string;
  fullName?: string;
  isLoggedIn: boolean;
}

export interface PasswordResetState {
  email: string;
  resetToken: string;
}

export type ProfileTab =
  | "info"
  | "password"
  | "reputation"
  | "wallet"
  | "account"
  | "seller-registration";

export type AdminUserSort =
  "NEWEST" | "OLDEST" | "NAME_ASC" | "NAME_DESC" | "SESSIONS_DESC";

export interface RouteState {
  view: AuthView;
  tab: ProfileTab;
  redirect?: "cart" | "checkout";
  directBuy?: DirectBuyIntent;
  productId?: string;
  orderId?: string;
  auctionId?: string;
  chatConversationId?: string;
  sellerName?: string;
  userId?: string;
  sellerApplicationStatus?: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  sellerApplicationPage?: number;
  sellerApplicationLimit?: number;
  adminUserSearch?: string;
  adminUserRole?: string;
  adminUserStatus?: string;
  adminUserTab?: "ACTIVE_USERS" | "TRASH";
  adminUserSort?: AdminUserSort;
  adminUserPage?: number;
  adminUserLimit?: number;
  sellerProductSearch?: string;
  sellerProductStatus?: "DRAFT" | "ACTIVE" | "INACTIVE" | "ARCHIVED";
  sellerProductPage?: number;
  sellerProductLimit?: number;
}
