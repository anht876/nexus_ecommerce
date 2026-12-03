import React from "react";
import type { StoredUser, UserProfile } from "../types/authType";
import type { AuthView, ProfileTab } from "../types/appType";
import type { DirectBuyIntent } from "../types/checkoutType";
import type { SellerUpgradeNotification } from "../types/realtimeType";
import { HomeHeader } from "./HomeHeader";
import { ChatUnreadCountContext } from "./ChatUnreadCountContext";
import { AuthRouteGroups } from "./routing/AuthRouteGroups";
import { AppRouteGroups } from "./routing/AppRouteGroups";
import { MarketplaceRouteGroups } from "./routing/MarketplaceRouteGroups";

type AppRouterProps = {
  currentView: AuthView;
  profileTab: ProfileTab;
  isLoggedIn: boolean;
  currentUser: StoredUser | null;
  selectedProductId: string;
  directBuy?: DirectBuyIntent;
  selectedOrderId: string | null;
  selectedChatConversationId: string | null;
  selectedAuctionId: string;
  selectedSellerName: string;
  productSearchQuery: string;
  emailForReset: string;
  developmentResetToken: string;
  passwordReset: { email: string; resetToken: string };
  successInfo: { message: string; subMessage: string };
  navigateTo: (
    view: AuthView,
    tab?: ProfileTab,
    itemId?: string,
    sellerName?: string,
    directBuy?: DirectBuyIntent,
  ) => void;
  onLoginSuccess: (email: string) => void;
  onRegisterSuccess: (data: { email: string; fullName: string }) => void;
  onSetEmailForReset: (email: string) => void;
  onSetDevelopmentResetToken: (token: string) => void;
  onVerified: (resetToken: string) => void;
  onResetSuccess: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onLogout: () => void;
  onSearch: (query: string) => void;
  onShowToast: (
    message: string,
    variant?: "success" | "error" | "info",
  ) => void;
  chatUnreadCount: number;
  notifications: SellerUpgradeNotification[];
  onMarkNotificationRead: (notificationId: string) => void;
  onMarkAllNotificationsRead: () => void;
  onRemoveNotification: (notificationId: string) => void;
  onSelectNotification: (notification: SellerUpgradeNotification) => void;
};

export function AppRouter({
  currentView,
  profileTab,
  isLoggedIn,
  currentUser,
  selectedProductId,
  directBuy,
  selectedOrderId,
  selectedChatConversationId,
  selectedAuctionId,
  selectedSellerName,
  productSearchQuery,
  emailForReset,
  developmentResetToken,
  passwordReset,
  successInfo,
  navigateTo,
  onLoginSuccess,
  onRegisterSuccess,
  onSetEmailForReset,
  onSetDevelopmentResetToken,
  onVerified,
  onResetSuccess,
  onProfileUpdated,
  onLogout,
  onSearch,
  onShowToast,
  chatUnreadCount,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRemoveNotification,
  onSelectNotification,
}: AppRouterProps) {
  const isMarketplaceView = [
    "products",
    "product-detail",
    "auctions",
    "auction-detail",
    "reputation",
    "orders",
    "chat",
  ].includes(currentView);

  return (
    <ChatUnreadCountContext.Provider value={chatUnreadCount}>
      <div className="relative min-h-screen bg-white">
        {isMarketplaceView && (
          <HomeHeader
            isLoggedIn={isLoggedIn}
            user={currentUser}
            onGoToHome={() => navigateTo("home")}
            onGoToLogin={() => navigateTo("login")}
            onGoToRegister={() => navigateTo("register")}
            onGoToProfile={(tab = "info") => navigateTo("profile", tab)}
            onGoToSellerProducts={() => navigateTo("seller-products")}
            onGoToAdmin={() => navigateTo("admin-users")}
            onLogout={onLogout}
            onGoToPromotions={() => navigateTo("promotions")}
            onOpenProducts={() => navigateTo("products")}
            onOpenAuctions={() => navigateTo("auctions")}
            onOpenOrders={() => navigateTo("orders")}
            onOpenChat={() => navigateTo("chat")}
            chatUnreadCount={chatUnreadCount}
            onGoToCart={() => navigateTo("cart")}
            onSearch={onSearch}
            notifications={notifications}
            onMarkNotificationRead={onMarkNotificationRead}
            onMarkAllNotificationsRead={onMarkAllNotificationsRead}
            onRemoveNotification={onRemoveNotification}
            onSelectNotification={onSelectNotification}
            initialTab={
              currentView === "products" || currentView === "product-detail"
                ? "products"
                : currentView === "auctions" || currentView === "auction-detail"
                  ? "auctions"
                  : currentView === "orders"
                    ? "orders"
                    : currentView === "chat"
                      ? "chat"
                      : "none"
            }
          />
        )}
        <AppRouteGroups
          currentView={currentView}
          currentUser={currentUser}
          navigateTo={navigateTo}
          onProfileUpdated={onProfileUpdated}
          onLogout={onLogout}
        />
        <AuthRouteGroups
          currentView={currentView}
          navigateTo={navigateTo}
          onLoginSuccess={onLoginSuccess}
          onRegisterSuccess={onRegisterSuccess}
          emailForReset={emailForReset}
          onSetEmailForReset={onSetEmailForReset}
          developmentResetToken={developmentResetToken}
          onSetDevelopmentResetToken={onSetDevelopmentResetToken}
          onVerified={onVerified}
          passwordReset={passwordReset}
          onResetSuccess={onResetSuccess}
          successInfo={successInfo}
        />
        <MarketplaceRouteGroups
          currentView={currentView}
          isLoggedIn={isLoggedIn}
          currentUser={currentUser}
          profileTab={profileTab}
          selectedProductId={selectedProductId}
          directBuy={directBuy}
          selectedOrderId={selectedOrderId}
          selectedChatConversationId={selectedChatConversationId}
          selectedAuctionId={selectedAuctionId}
          selectedSellerName={selectedSellerName}
          productSearchQuery={productSearchQuery}
          navigateTo={navigateTo}
          onProfileUpdated={onProfileUpdated}
          onLogout={onLogout}
          onSearch={onSearch}
          onShowToast={onShowToast}
          notifications={notifications}
          onMarkNotificationRead={onMarkNotificationRead}
          onMarkAllNotificationsRead={onMarkAllNotificationsRead}
          onRemoveNotification={onRemoveNotification}
          onSelectNotification={onSelectNotification}
        />
      </div>
    </ChatUnreadCountContext.Provider>
  );
}
