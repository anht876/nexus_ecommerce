import { useEffect, useRef, useState } from "react";
import type { AuthView, ProfileTab, RouteState } from "../types/appType";
import type { DirectBuyIntent } from "../types/checkoutType";
import {
  createLoginRedirectUrl,
  createRouteUrl,
  isAdminView,
  isSupportView,
  readRoute,
} from "../utils/routeUtils";
import {
  hasAdminAccess,
  hasSellerAccess,
  hasStoredSession,
  hasSupportAccess,
  isSupportOnlyStaff,
} from "../store/authStorage";

export type ToastHandler = (
  message: string,
  variant?: "success" | "error" | "info",
) => void;

export type AppNavigate = (
  view: AuthView,
  tab?: ProfileTab,
  itemId?: string,
  sellerName?: string,
  directBuy?: DirectBuyIntent,
) => void;

export type AppNavigationRef = {
  navigateTo: AppNavigate;
  getPendingRedirect: () => "cart" | "checkout" | null;
  getPendingDirectBuy: () => DirectBuyIntent | undefined;
  clearPendingRedirect: () => void;
};

const SUPPORT_HOME: AuthView = "support-users";
const staffAllowedViews: AuthView[] = ["success"];

function isConsoleView(view: AuthView): boolean {
  return isAdminView(view) || isSupportView(view);
}

function hasConsoleAccess(view: AuthView): boolean {
  return isSupportView(view) ? hasSupportAccess() : hasAdminAccess();
}

function shouldLockToSupportConsole(view: AuthView): boolean {
  if (!isSupportOnlyStaff()) return false;
  if (isSupportView(view)) return false;
  return !staffAllowedViews.includes(view);
}

type RouteGuardResult = {
  view: AuthView;
  message?: string;
};

function guardRoute(view: AuthView): RouteGuardResult {
  if (shouldLockToSupportConsole(view)) {
    return { view: SUPPORT_HOME };
  }
  if ((view === "chat" || view === "orders") && !hasStoredSession()) {
    return {
      view: "login",
      message: "Vui lòng đăng nhập để tiếp tục.",
    };
  }
  if (view === "profile" && !hasStoredSession()) {
    return {
      view: "login",
      message: "Vui lòng đăng nhập để tiếp tục.",
    };
  }
  if (view.startsWith("seller-") && !hasStoredSession()) {
    return {
      view: "login",
      message: "Vui lòng đăng nhập để tiếp tục.",
    };
  }
  if (view.startsWith("seller-") && !hasSellerAccess()) {
    return {
      view: "profile",
      message: "Tài khoản chưa có quyền sử dụng Kênh Người Bán.",
    };
  }
  if (!isConsoleView(view)) return { view };
  if (!hasStoredSession()) {
    return {
      view: "login",
      message: "Vui lòng đăng nhập để tiếp tục.",
    };
  }
  if (!hasConsoleAccess(view)) {
    return {
      view: "home",
      message: "Bạn không có quyền truy cập khu vực này.",
    };
  }
  return { view };
}

type Props = {
  onShowToast: ToastHandler;
};

export function useAppNavigation({ onShowToast }: Props) {
  const initialRouteRef = useRef(readRoute());
  const initialRoute = initialRouteRef.current;
  const [currentView, setCurrentView] = useState<AuthView>(
    () => guardRoute(initialRoute.view).view,
  );
  const [profileTab, setProfileTab] = useState<ProfileTab>(initialRoute.tab);
  const [selectedProductId, setSelectedProductId] = useState(
    initialRoute.productId || "",
  );
  const [directBuy, setDirectBuy] = useState<DirectBuyIntent | undefined>(
    initialRoute.directBuy,
  );
  const directBuyRef = useRef(directBuy);
  directBuyRef.current = directBuy;
  const [selectedAuctionId, setSelectedAuctionId] = useState(
    initialRoute.auctionId || "kanso-35",
  );
  const [selectedSellerName, setSelectedSellerName] = useState(
    initialRoute.sellerName || "Nori Studio",
  );
  // Máy chủ gắn orderId vào URL khi chuyển hướng về sau thanh toán.
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    initialRoute.orderId || null,
  );
  const [selectedChatConversationId, setSelectedChatConversationId] = useState<
    string | null
  >(initialRoute.chatConversationId || null);
  const [pendingRedirect, setPendingRedirect] = useState<
    "cart" | "checkout" | null
  >(initialRoute.redirect || null);
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const pendingRedirectRef = useRef(pendingRedirect);
  pendingRedirectRef.current = pendingRedirect;

  useEffect(() => {
    if (initialRoute.view === "checkout" && !hasStoredSession()) {
      setPendingRedirect("checkout");
      const loginUrl = createLoginRedirectUrl("checkout");
      if (initialRoute.directBuy) {
        loginUrl.searchParams.set("skuId", initialRoute.directBuy.skuId);
        loginUrl.searchParams.set(
          "quantity",
          String(initialRoute.directBuy.quantity),
        );
      }
      window.history.replaceState(
        {
          view: "login",
          tab: initialRoute.tab,
          redirect: "checkout",
          directBuy: initialRoute.directBuy,
        },
        "",
        loginUrl,
      );
      setCurrentView("login");
      onShowToast("Vui lòng đăng nhập để tiếp tục thanh toán.", "info");
      return;
    }
    const initialGuard = guardRoute(initialRoute.view);
    if (initialGuard.view !== initialRoute.view) {
      const url = new URL(window.location.href);
      url.searchParams.set("view", initialGuard.view);
      window.history.replaceState({ view: initialGuard.view }, "", url);
      setCurrentView(initialGuard.view);
      if (initialGuard.message) {
        onShowToast(initialGuard.message, "info");
      }
      return;
    }
    window.history.replaceState(initialRoute, "", window.location.href);
  }, [initialRoute, onShowToast]);

  const navigateTo: AppNavigate = (
    requestedView,
    tab,
    itemId,
    sellerName,
    nextDirectBuy,
  ) => {
    const guard = guardRoute(requestedView);
    const view = guard.view;

    if (view !== requestedView) {
      const url = new URL(window.location.href);
      url.searchParams.set("view", view);
      window.history.pushState({ view }, "", url);
      setCurrentView(view);
      if (guard.message) onShowToast(guard.message, "info");
      return;
    }
    if (view === "checkout" && !hasStoredSession()) {
      setPendingRedirect("checkout");
      const loginUrl = createLoginRedirectUrl("checkout");
      if (nextDirectBuy) {
        loginUrl.searchParams.set("skuId", nextDirectBuy.skuId);
        loginUrl.searchParams.set("quantity", String(nextDirectBuy.quantity));
      }
      window.history.pushState(
        {
          view: "login",
          tab: profileTab,
          redirect: "checkout",
          directBuy: nextDirectBuy,
        },
        "",
        loginUrl,
      );
      setCurrentView("login");
      onShowToast("Vui lòng đăng nhập để tiếp tục thanh toán.", "info");
      return;
    }
    if (view === "product-detail" && itemId) {
      setSelectedProductId(itemId);
    }
    if (view === "checkout") {
      setDirectBuy(nextDirectBuy);
    }
    if (view === "auction-detail" && itemId) {
      setSelectedAuctionId(itemId);
    }
    if (view === "orders") {
      setSelectedOrderId(itemId || null);
    }
    if (view === "chat") {
      setSelectedChatConversationId(itemId || null);
    }
    if (view === "reputation" && sellerName) {
      setSelectedSellerName(sellerName);
    }
    const { routeState, url } = createRouteUrl(
      view,
      tab || profileTab,
      itemId,
      sellerName,
      selectedProductId,
      selectedAuctionId,
      selectedSellerName,
      nextDirectBuy,
    );
    window.history.pushState(routeState, "", url);
    if (view === "profile" && tab) {
      setProfileTab(tab);
    }
    setCurrentView(view);
  };

  useEffect(() => {
    const handlePopState = () => {
      const route: RouteState = readRoute();
      if (route.redirect) {
        setPendingRedirect(route.redirect);
      }
      if (route.view === "checkout" && !hasStoredSession()) {
        setPendingRedirect("checkout");
        const loginUrl = createLoginRedirectUrl("checkout");
        if (route.directBuy) {
          loginUrl.searchParams.set("skuId", route.directBuy.skuId);
          loginUrl.searchParams.set(
            "quantity",
            String(route.directBuy.quantity),
          );
        }
        window.history.replaceState(
          {
            view: "login",
            tab: route.tab,
            redirect: "checkout",
            directBuy: route.directBuy,
          },
          "",
          loginUrl,
        );
        setCurrentView("login");
        onShowToast("Vui lòng đăng nhập để tiếp tục thanh toán.", "info");
        return;
      }
      setSelectedOrderId(route.orderId || null);
      setSelectedChatConversationId(route.chatConversationId || null);
      setDirectBuy(route.directBuy);
      if (route.productId) {
        setSelectedProductId(route.productId);
      }
      if (route.auctionId) {
        setSelectedAuctionId(route.auctionId);
      }
      if (route.sellerName) {
        setSelectedSellerName(route.sellerName);
      }
      const guard = guardRoute(route.view);
      if (guard.view !== route.view) {
        const url = new URL(window.location.href);
        url.searchParams.set("view", guard.view);
        window.history.replaceState({ view: guard.view }, "", url);
        setCurrentView(guard.view);
        if (guard.message) onShowToast(guard.message, "info");
        return;
      }
      if (route.view === "profile") {
        setProfileTab(route.tab);
      }
      setCurrentView(route.view);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  return {
    currentView,
    profileTab,
    selectedProductId,
    directBuy,
    selectedAuctionId,
    selectedSellerName,
    selectedOrderId,
    selectedChatConversationId,
    pendingRedirect,
    productSearchQuery,
    setProductSearchQuery,
    setPendingRedirect,
    navigateTo,
    navigationRef: {
      navigateTo,
      getPendingRedirect: () => pendingRedirectRef.current,
      getPendingDirectBuy: () => directBuyRef.current,
      clearPendingRedirect: () => setPendingRedirect(null),
    } satisfies AppNavigationRef,
  };
}
