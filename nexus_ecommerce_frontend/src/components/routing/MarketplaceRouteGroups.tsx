import React from "react";
import { createChatConversation } from "../../api/chatApi";
import type { StoredUser, UserProfile } from "../../types/authType";
import type { AuthView, ProfileTab } from "../../types/appType";
import type { DirectBuyIntent } from "../../types/checkoutType";
import type { SellerUpgradeNotification } from "../../types/realtimeType";
import type { ToastVariant } from "../Toast";
import { getFriendlyErrorMessage } from "../../utils/apiErrorHelpers";

const ChatView = React.lazy(() =>
  import("../../pages/ChatView").then(({ ChatView }) => ({
    default: ChatView,
  })),
);

const AuctionsView = React.lazy(() =>
  import("../../pages/AuctionsView").then(({ AuctionsView }) => ({
    default: AuctionsView,
  })),
);
const BuyerOrdersView = React.lazy(() =>
  import("../../pages/BuyerOrdersView").then(({ BuyerOrdersView }) => ({
    default: BuyerOrdersView,
  })),
);
const AuctionDetailView = React.lazy(() =>
  import("../../pages/AuctionDetailView").then(({ AuctionDetailView }) => ({
    default: AuctionDetailView,
  })),
);
const PaymentResultView = React.lazy(() =>
  import("../../pages/PaymentResultView").then(({ PaymentResultView }) => ({
    default: PaymentResultView,
  })),
);
const CartView = React.lazy(() =>
  import("../../pages/CartView").then(({ CartView }) => ({
    default: CartView,
  })),
);
const CheckoutView = React.lazy(() =>
  import("../../pages/CheckoutView").then(({ CheckoutView }) => ({
    default: CheckoutView,
  })),
);
const HomeView = React.lazy(() =>
  import("../../pages/HomeView").then(({ HomeView }) => ({
    default: HomeView,
  })),
);
const ProductDetailView = React.lazy(() =>
  import("../../pages/ProductDetailView").then(({ ProductDetailView }) => ({
    default: ProductDetailView,
  })),
);
const ProductsView = React.lazy(() =>
  import("../../pages/ProductsView").then(({ ProductsView }) => ({
    default: ProductsView,
  })),
);
const ProfileView = React.lazy(() =>
  import("../../pages/ProfileView").then(({ ProfileView }) => ({
    default: ProfileView,
  })),
);
const PromotionsView = React.lazy(() =>
  import("../../pages/PromotionsView").then(({ PromotionsView }) => ({
    default: PromotionsView,
  })),
);
const ReputationView = React.lazy(() =>
  import("../../pages/ReputationView").then(({ ReputationView }) => ({
    default: ReputationView,
  })),
);

type Navigate = (
  view: AuthView,
  tab?: ProfileTab,
  itemId?: string,
  sellerName?: string,
  directBuy?: DirectBuyIntent,
) => void;

type Props = {
  currentView: AuthView;
  isLoggedIn: boolean;
  currentUser: StoredUser | null;
  profileTab: ProfileTab;
  selectedProductId: string;
  directBuy?: DirectBuyIntent;
  selectedOrderId: string | null;
  selectedChatConversationId: string | null;
  selectedAuctionId: string;
  selectedSellerName: string;
  productSearchQuery: string;
  navigateTo: Navigate;
  onProfileUpdated: (profile: UserProfile) => void;
  onLogout: () => void;
  onSearch: (query: string) => void;
  notifications: SellerUpgradeNotification[];
  onMarkNotificationRead: (notificationId: string) => void;
  onMarkAllNotificationsRead: () => void;
  onRemoveNotification: (notificationId: string) => void;
  onSelectNotification: (notification: SellerUpgradeNotification) => void;
  onShowToast: (message: string, variant?: ToastVariant) => void;
};

export function MarketplaceRouteGroups({
  currentView,
  isLoggedIn,
  currentUser,
  profileTab,
  selectedProductId,
  directBuy,
  selectedOrderId,
  selectedChatConversationId,
  selectedAuctionId,
  selectedSellerName,
  productSearchQuery,
  navigateTo,
  onProfileUpdated,
  onLogout,
  onSearch,
  onShowToast,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRemoveNotification,
  onSelectNotification,
}: Props) {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-white" />}>
      <>
        {currentView === "home" && (
          <HomeView
            isLoggedIn={isLoggedIn}
            user={currentUser}
            onGoToLogin={() => navigateTo("login")}
            onGoToRegister={() => navigateTo("register")}
            onGoToProfile={(tab = "info") => navigateTo("profile", tab)}
            onGoToSellerProducts={() => navigateTo("seller-products")}
            onGoToAdmin={() => navigateTo("admin-users")}
            onGoToHome={() => navigateTo("home")}
            onLogout={onLogout}
            onGoToPromotions={() => navigateTo("promotions")}
            onGoToCart={() => navigateTo("cart")}
            onOpenProducts={() => navigateTo("products")}
            onOpenProduct={(id) => navigateTo("product-detail", undefined, id)}
            onOpenAuctions={() => navigateTo("auctions")}
            onOpenOrders={() => navigateTo("orders")}
            onOpenChat={() => navigateTo("chat")}
            onOpenAuction={(id) => navigateTo("auction-detail", undefined, id)}
            onShowToast={(message) => onShowToast(message, "info")}
            notifications={notifications}
            onMarkNotificationRead={onMarkNotificationRead}
            onMarkAllNotificationsRead={onMarkAllNotificationsRead}
            onRemoveNotification={onRemoveNotification}
            onSelectNotification={onSelectNotification}
          />
        )}
        {currentView === "profile" && (
          <ProfileView
            initialTab={profileTab}
            onNavigate={navigateTo}
            onProfileUpdated={onProfileUpdated}
            onLogout={onLogout}
            notifications={notifications}
            onMarkNotificationRead={onMarkNotificationRead}
            onMarkAllNotificationsRead={onMarkAllNotificationsRead}
            onRemoveNotification={onRemoveNotification}
            onSelectNotification={onSelectNotification}
          />
        )}
        {currentView === "promotions" && (
          <PromotionsView
            isLoggedIn={isLoggedIn}
            user={currentUser}
            onGoToHome={() => navigateTo("home")}
            onGoToCart={() => navigateTo("cart")}
            onOpenProducts={() => navigateTo("products")}
            onOpenAuctions={() => navigateTo("auctions")}
            onOpenOrders={() => navigateTo("orders")}
            onGoToLogin={() => navigateTo("login")}
            onGoToRegister={() => navigateTo("register")}
            onGoToProfile={(tab = "info") => navigateTo("profile", tab)}
            onGoToSellerProducts={() => navigateTo("seller-products")}
            onGoToAdmin={() => navigateTo("admin-users")}
            onLogout={onLogout}
          />
        )}
        {currentView === "cart" && (
          <CartView
            isLoggedIn={isLoggedIn}
            user={currentUser}
            onGoToHome={() => navigateTo("home")}
            onGoToPromotions={() => navigateTo("promotions")}
            onGoToCart={() => navigateTo("cart")}
            onOpenProducts={() => navigateTo("products")}
            onOpenAuctions={() => navigateTo("auctions")}
            onOpenOrders={() => navigateTo("orders")}
            onGoToLogin={() => navigateTo("login")}
            onGoToRegister={() => navigateTo("register")}
            onGoToProfile={(tab = "info") => navigateTo("profile", tab)}
            onGoToAdmin={() => navigateTo("admin-users")}
            onLogout={onLogout}
            onProceedToCheckout={() => navigateTo("checkout")}
          />
        )}
        {currentView === "checkout" && (
          <CheckoutView
            isLoggedIn={isLoggedIn}
            directBuy={directBuy}
            user={currentUser}
            onGoToHome={() => navigateTo("home")}
            onGoToOrder={(orderId) => navigateTo("orders", undefined, orderId)}
            onGoToPromotions={() => navigateTo("promotions")}
            onGoToCart={() => navigateTo("cart")}
            onOpenProducts={() => navigateTo("products")}
            onOpenAuctions={() => navigateTo("auctions")}
            onOpenOrders={() => navigateTo("orders")}
            onGoToLogin={() => navigateTo("login")}
            onGoToRegister={() => navigateTo("register")}
            onGoToProfile={(tab = "info") => navigateTo("profile", tab)}
            onGoToSellerProducts={() => navigateTo("seller-products")}
            onGoToAdmin={() => navigateTo("admin-users")}
            onLogout={onLogout}
          />
        )}
        {currentView === "payment-result" && (
          <PaymentResultView
            orderId={selectedOrderId}
            isLoggedIn={isLoggedIn}
            user={currentUser}
            onGoToHome={() => navigateTo("home")}
            onGoToCart={() => navigateTo("cart")}
            onGoToPromotions={() => navigateTo("promotions")}
            onOpenProducts={() => navigateTo("products")}
            onOpenAuctions={() => navigateTo("auctions")}
            onOpenOrders={() => navigateTo("orders")}
            onGoToLogin={() => navigateTo("login")}
            onGoToRegister={() => navigateTo("register")}
            onGoToProfile={(tab = "info") => navigateTo("profile", tab)}
            onGoToAdmin={() => navigateTo("admin-users")}
            onLogout={onLogout}
          />
        )}
        {currentView === "orders" && (
          <BuyerOrdersView
            selectedOrderId={selectedOrderId}
            onOpenOrder={(orderId) => navigateTo("orders", undefined, orderId)}
            onNavigateHome={() => navigateTo("home")}
          />
        )}
        {currentView === "chat" && (
          <ChatView
            currentUser={currentUser}
            initialConversationId={selectedChatConversationId}
            onConversationChange={(conversationId) =>
              navigateTo("chat", undefined, conversationId || undefined)
            }
            onBack={() => navigateTo("home")}
          />
        )}
        {currentView === "products" && (
          <ProductsView
            onBack={() => navigateTo("home")}
            onOpenProduct={(id) => navigateTo("product-detail", undefined, id)}
            initialQuery={productSearchQuery}
          />
        )}
        {currentView === "product-detail" && (
          <ProductDetailView
            productId={selectedProductId}
            isLoggedIn={isLoggedIn}
            currentUser={currentUser}
            onBack={() => navigateTo("products")}
            onShowToast={onShowToast}
            onOpenReputation={(sellerName) =>
              navigateTo("reputation", undefined, undefined, sellerName)
            }
            onOpenChat={(sellerId, productId) => {
              if (!isLoggedIn) {
                navigateTo("login");
                return;
              }
              createChatConversation(sellerId, productId)
                .then(({ conversation }) => {
                  navigateTo("chat", undefined, conversation.id);
                })
                .catch((error: unknown) => {
                  onShowToast(
                    getFriendlyErrorMessage(
                      error,
                      "Không thể mở cuộc trò chuyện. Vui lòng thử lại.",
                    ),
                    "error",
                  );
                });
            }}
            onGoToCheckout={(intent) =>
              navigateTo("checkout", undefined, undefined, undefined, intent)
            }
          />
        )}
        {currentView === "auctions" && (
          <AuctionsView
            onBack={() => navigateTo("home")}
            onOpenAuction={(id) => navigateTo("auction-detail", undefined, id)}
          />
        )}
        {currentView === "auction-detail" && (
          <AuctionDetailView
            auctionId={selectedAuctionId}
            isLoggedIn={isLoggedIn}
            currentUser={currentUser}
            onBack={() => navigateTo("auctions")}
            onGoToLogin={() => navigateTo("login")}
            onOpenReputation={(sellerName) =>
              navigateTo("reputation", undefined, undefined, sellerName)
            }
            onShowToast={onShowToast}
          />
        )}
        {currentView === "reputation" && (
          <ReputationView
            sellerName={selectedSellerName}
            onBack={() => window.history.back()}
          />
        )}
      </>
    </React.Suspense>
  );
}
