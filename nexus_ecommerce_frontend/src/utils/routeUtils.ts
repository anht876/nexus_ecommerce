import type {
  AdminUserSort,
  AuthView,
  ProfileTab,
  RouteState,
} from "../types/appType";
import type { DirectBuyIntent } from "../types/checkoutType";
import type { SellerApplicationStatus } from "../types/supportType";

const views: AuthView[] = [
  "home",
  "login",
  "register",
  "forgot-password",
  "verify-code",
  "reset-password",
  "profile",
  "promotions",
  "cart",
  "checkout",
  "success",
  "payment-result",
  "products",
  "product-detail",
  "auctions",
  "auction-detail",
  "reputation",
  "orders",
  "chat",
  "admin-dashboard",
  "admin-users",
  "admin-reputation",
  "admin-auctions",
  "admin-orders",
  "admin-inventory",
  "admin-seller-applications",
  "admin-roles",
  "admin-categories",
  "seller-dashboard",
  "seller-products",
  "seller-inventory",
  "seller-orders",
  "seller-auctions",
  "seller-reputation",
  "seller-notifications",
  "seller-notification-preferences",
  "support-users",
  "support-reputation",
  "support-sellers",
  "support-orders",
  "support-shipping",
  "support-event-logs",
  "support-profile",
  "support-health",
];

const profileTabs: ProfileTab[] = [
  "info",
  "password",
  "reputation",
  "wallet",
  "account",
  "seller-registration",
];
const sellerApplicationStatuses: SellerApplicationStatus[] = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
];
const adminUserSorts: AdminUserSort[] = [
  "NEWEST",
  "OLDEST",
  "NAME_ASC",
  "NAME_DESC",
  "SESSIONS_DESC",
];
const adminUserTabs = ["ACTIVE_USERS", "TRASH"] as const;
const listLimits = [10, 20, 50];

function readPositiveInt(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return parsed > 0 ? parsed : undefined;
}

function readListLimit(value: string | null): number | undefined {
  const parsed = readPositiveInt(value);
  return parsed && listLimits.includes(parsed) ? parsed : undefined;
}

function readAllowedValue<T extends string>(
  value: string | null,
  allowed: readonly T[],
): T | undefined {
  return value && allowed.includes(value as T) ? (value as T) : undefined;
}

export function isSupportView(view: AuthView): boolean {
  return view.startsWith("support-");
}

export function isAdminView(view: AuthView): boolean {
  return (
    view === "admin-dashboard" ||
    view === "admin-users" ||
    view === "admin-reputation" ||
    view === "admin-auctions" ||
    view === "admin-orders" ||
    view === "admin-inventory" ||
    view === "admin-seller-applications" ||
    view === "admin-roles" ||
    view === "admin-categories"
  );
}

function readDirectBuy(params: URLSearchParams): DirectBuyIntent | undefined {
  const skuId = params.get("skuId") || "";
  const quantity = Number(params.get("quantity"));
  return skuId && Number.isSafeInteger(quantity) && quantity > 0
    ? { skuId, quantity }
    : undefined;
}

export function readRoute(): RouteState {
  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get("view");
  const tabParam = params.get("tab");

  return {
    view: views.includes(viewParam as AuthView)
      ? (viewParam as AuthView)
      : "home",
    tab: profileTabs.includes(tabParam as ProfileTab)
      ? (tabParam as ProfileTab)
      : "info",
    redirect:
      params.get("redirect") === "cart" || params.get("redirect") === "checkout"
        ? (params.get("redirect") as "cart" | "checkout")
        : undefined,
    directBuy: readDirectBuy(params),
    productId: params.get("productId") || undefined,
    orderId: params.get("orderId") || undefined,
    auctionId: params.get("auctionId") || undefined,
    chatConversationId: params.get("conversationId") || undefined,
    sellerName: params.get("seller") || undefined,
    userId: params.get("userId") || undefined,
    sellerApplicationStatus: sellerApplicationStatuses.includes(
      params.get("sellerStatus") as SellerApplicationStatus,
    )
      ? (params.get("sellerStatus") as SellerApplicationStatus)
      : undefined,
    sellerApplicationPage: readPositiveInt(params.get("sellerPage")),
    sellerApplicationLimit: readListLimit(params.get("sellerLimit")),
    sellerProductSearch: params.get("sellerProductSearch") || undefined,
    sellerProductStatus: readAllowedValue(params.get("sellerProductStatus"), [
      "DRAFT",
      "ACTIVE",
      "INACTIVE",
      "ARCHIVED",
    ]),
    sellerProductPage: readPositiveInt(params.get("sellerProductPage")),
    sellerProductLimit: readListLimit(params.get("sellerProductLimit")),
    adminUserSearch: params.get("userSearch") || undefined,
    adminUserRole: readAllowedValue(params.get("userRole"), [
      "BUYER",
      "SELLER",
    ]),
    adminUserStatus: readAllowedValue(params.get("userStatus"), [
      "ACTIVE",
      "SUSPENDED",
    ]),
    adminUserTab: adminUserTabs.includes(
      params.get("userTab") as (typeof adminUserTabs)[number],
    )
      ? (params.get("userTab") as (typeof adminUserTabs)[number])
      : undefined,
    adminUserSort: adminUserSorts.includes(
      params.get("userSort") as AdminUserSort,
    )
      ? (params.get("userSort") as AdminUserSort)
      : undefined,
    adminUserPage: readPositiveInt(params.get("userPage")),
    adminUserLimit: readListLimit(params.get("userLimit")),
  };
}

export function createRouteUrl(
  view: AuthView,
  tab: ProfileTab,
  itemId: string | undefined,
  sellerName: string | undefined,
  selectedProductId: string,
  selectedAuctionId: string,
  selectedSellerName: string,
  directBuy?: DirectBuyIntent,
): { routeState: RouteState; url: URL } {
  const url = new URL(window.location.href);
  const keptUserId = url.searchParams.get("userId") || undefined;

  url.searchParams.set("view", view);
  url.searchParams.delete("redirect");
  url.searchParams.delete("productId");
  url.searchParams.delete("orderId");
  url.searchParams.delete("auctionId");
  url.searchParams.delete("conversationId");
  url.searchParams.delete("seller");
  url.searchParams.delete("userId");
  url.searchParams.delete("skuId");
  url.searchParams.delete("quantity");
  // Tham số do cổng thanh toán gắn vào. Không xoá thì `status=CANCELLED` sẽ bám
  // theo người dùng qua mọi lần chuyển trang cho tới khi họ tải lại trang, và
  // trang kết quả thanh toán đọc đúng các tham số này.
  url.searchParams.delete("cancel");
  url.searchParams.delete("cancelled");
  url.searchParams.delete("status");
  url.searchParams.delete("code");
  url.searchParams.delete("id");
  url.searchParams.delete("orderCode");
  url.searchParams.delete("ordercode");

  if (view === "profile") {
    url.searchParams.set("tab", tab);
  } else {
    url.searchParams.delete("tab");
  }
  if (view === "product-detail") {
    url.searchParams.set("productId", itemId || selectedProductId);
  }
  if (view === "auction-detail") {
    url.searchParams.set("auctionId", itemId || selectedAuctionId);
  }
  if (view === "orders" && itemId) {
    url.searchParams.set("orderId", itemId);
  }
  if (view === "chat" && itemId) {
    url.searchParams.set("conversationId", itemId);
  }
  if (view === "reputation") {
    url.searchParams.set("seller", sellerName || selectedSellerName);
  }
  if (view === "checkout" && directBuy) {
    url.searchParams.set("skuId", directBuy.skuId);
    url.searchParams.set("quantity", String(directBuy.quantity));
  }
  if (isSupportView(view) || view === "admin-reputation") {
    const selectedUserId = itemId || keptUserId;
    if (selectedUserId) {
      url.searchParams.set("userId", selectedUserId);
    }
  }

  return {
    routeState: {
      view,
      tab,
      directBuy: readDirectBuy(url.searchParams),
      productId: url.searchParams.get("productId") || undefined,
      orderId: url.searchParams.get("orderId") || undefined,
      auctionId: url.searchParams.get("auctionId") || undefined,
      chatConversationId: url.searchParams.get("conversationId") || undefined,
      sellerName: url.searchParams.get("seller") || undefined,
      userId: url.searchParams.get("userId") || undefined,
    },
    url,
  };
}

/** Keep current admin list state in address bar without adding history entries. */
export function replaceAdminListParams(
  values: Partial<{
    sellerStatus: SellerApplicationStatus;
    sellerPage: number;
    sellerLimit: number;
    sellerProductSearch: string;
    sellerProductStatus: string;
    sellerProductPage: number;
    sellerProductLimit: number;
    userSearch: string;
    userRole: string;
    userStatus: string;
    userTab: "ACTIVE_USERS" | "TRASH";
    userSort: AdminUserSort;
    userPage: number;
    userLimit: number;
  }>,
): void {
  const url = new URL(window.location.href);
  const params = [
    ["sellerStatus", values.sellerStatus],
    ["sellerPage", values.sellerPage],
    ["sellerLimit", values.sellerLimit],
    ["sellerProductSearch", values.sellerProductSearch],
    ["sellerProductStatus", values.sellerProductStatus],
    ["sellerProductPage", values.sellerProductPage],
    ["sellerProductLimit", values.sellerProductLimit],
    ["userSearch", values.userSearch],
    ["userRole", values.userRole],
    ["userStatus", values.userStatus],
    ["userTab", values.userTab],
    ["userSort", values.userSort],
    ["userPage", values.userPage],
    ["userLimit", values.userLimit],
  ] as const;
  params.forEach(([key, value]) => {
    if (value === undefined) return;
    if (value === "" || value === "ALL") {
      url.searchParams.delete(key);
    } else {
      url.searchParams.set(key, String(value));
    }
  });
  window.history.replaceState(window.history.state, "", url);
}

/** Keep the inspected account in the address bar without adding a history entry. */
export function replaceSellerProductParams(
  values: Partial<{
    sellerProductSearch: string;
    sellerProductStatus: string;
    sellerProductPage: number;
    sellerProductLimit: number;
  }>,
): void {
  const url = new URL(window.location.href);
  const params = [
    ["sellerProductSearch", values.sellerProductSearch],
    ["sellerProductStatus", values.sellerProductStatus],
    ["sellerProductPage", values.sellerProductPage],
    ["sellerProductLimit", values.sellerProductLimit],
  ] as const;
  params.forEach(([key, value]) => {
    if (value === undefined || value === "") {
      url.searchParams.delete(key);
    } else {
      url.searchParams.set(key, String(value));
    }
  });
  window.history.replaceState(window.history.state, "", url);
}

export function replaceSupportUserParam(userId: string | null): void {
  const url = new URL(window.location.href);
  if (userId) {
    url.searchParams.set("userId", userId);
  } else {
    url.searchParams.delete("userId");
  }
  window.history.replaceState(window.history.state, "", url);
}

export function createLoginRedirectUrl(redirect: "cart" | "checkout"): URL {
  const url = new URL(window.location.href);
  url.searchParams.set("view", "login");
  url.searchParams.set("redirect", redirect);
  return url;
}
