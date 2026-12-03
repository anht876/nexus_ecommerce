import React, { useEffect, useState } from "react";
import { useCartQuantity } from "../store/cartStore";
import type { StoredUser } from "../types/authType";
import type { ProfileTab } from "../types/appType";
import { AccountMenu } from "./AccountMenu";
import { MobileMarketplaceMenu } from "./MobileMarketplaceMenu";
import { MessageCircle, Search, ShoppingCart } from "lucide-react";
import type { SellerUpgradeNotification } from "../types/realtimeType";
import { useGlobalChatUnreadCount } from "./ChatUnreadCountContext";

interface HomeHeaderProps {
  isLoggedIn: boolean;
  user: StoredUser | null;
  onGoToHome: () => void;
  onGoToLogin: () => void;
  onGoToRegister: () => void;
  onGoToProfile: (tab?: ProfileTab) => void;
  hasSellerAccess?: boolean;
  onGoToSellerProducts?: () => void;
  onGoToAdmin?: () => void;
  onLogout: () => void;
  onGoToPromotions?: () => void;
  onGoToCart?: () => void;
  onOpenProducts?: () => void;
  onOpenAuctions?: () => void;
  onOpenOrders: () => void;
  onOpenChat?: () => void;
  chatUnreadCount?: number;
  onSearch?: (query: string) => void;
  notifications?: SellerUpgradeNotification[];
  onMarkNotificationRead?: (notificationId: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onRemoveNotification?: (notificationId: string) => void;
  onSelectNotification?: (notification: SellerUpgradeNotification) => void;
  initialTab?:
    | "home"
    | "products"
    | "auctions"
    | "promotions"
    | "orders"
    | "chat"
    | "cart"
    | "none";
}

export const HomeHeader: React.FC<HomeHeaderProps> = ({
  isLoggedIn,
  user,
  onGoToHome,
  onGoToLogin,
  onGoToRegister,
  onGoToProfile,
  hasSellerAccess = false,
  onGoToSellerProducts,
  onGoToAdmin,
  onLogout,
  onGoToPromotions,
  onGoToCart,
  onOpenProducts,
  onOpenAuctions,
  onOpenOrders,
  onOpenChat,
  chatUnreadCount = 0,
  onSearch,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRemoveNotification,
  onSelectNotification,
  initialTab = "home",
}) => {
  const globalChatUnreadCount = useGlobalChatUnreadCount();
  const unreadCount = globalChatUnreadCount ?? chatUnreadCount;
  const cartCount = useCartQuantity();
  const displayName = user?.fullName || user?.email || "Tài khoản";
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(-2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "TK";
  const [activeTab, setActiveTab] = useState<
    | "home"
    | "products"
    | "auctions"
    | "promotions"
    | "orders"
    | "chat"
    | "cart"
    | "none"
    | "login"
    | "register"
  >(initialTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
    setMobileMenuOpen(false);
  }, [initialTab]);

  const submitSearch = () => {
    onSearch?.(searchQuery.trim());
  };

  return (
    <header className="w-full bg-white border-b border-border sticky top-0 z-40 font-sans">
      {/* Main navigation header */}
      <div className="max-w-[1400px] min-h-[72px] mx-auto px-4 py-3.5 sm:px-6 md:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 md:gap-8">
          {/* Brand Logo */}
          <button
            type="button"
            onClick={onGoToHome}
            className="flex shrink-0 cursor-pointer select-none items-center gap-2.5"
            aria-label="Trang chủ"
          >
            <div className="h-10 w-10 overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
              <img
                src="/nexus-logo-transparent-1024.png"
                alt="Nexus"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="flex flex-col">
              <span className="font-extrabold tracking-tight text-base text-heading leading-tight">
                NEXUS
              </span>
              <span className="text-[10px] tracking-widest text-muted font-semibold uppercase leading-tight">
                MARKETPLACE
              </span>
            </div>
          </button>

          {/* Global Search Bar */}
          <div className="flex-1 min-w-[220px] max-w-[432px] relative hidden md:block">
            <div className="flex items-center bg-surface rounded-lg border border-border overflow-hidden focus-within:border-primary focus-within:bg-white transition-all">
              <Search className="w-4 h-4 text-subtle ml-3 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") submitSearch();
                }}
                placeholder="Tìm kiếm đồ cổ, máy ảnh, đồng hồ..."
                className="w-full bg-transparent px-3 py-2 text-sm text-slate-dark placeholder-subtle outline-none"
              />
              <button
                type="button"
                onClick={submitSearch}
                className="bg-primary hover:bg-primary-hover text-white px-4 py-2 text-xs font-semibold shrink-0 transition-colors cursor-pointer"
              >
                Tìm kiếm
              </button>
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav className="order-3 hidden w-full shrink-0 items-center justify-center gap-1 text-sm font-semibold text-text sm:flex sm:gap-4 md:order-none md:w-auto md:justify-start md:gap-6">
            <button
              type="button"
              onClick={() => {
                setActiveTab("home");
                onGoToHome();
              }}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                activeTab === "home"
                  ? "bg-primary text-white"
                  : "hover:text-primary text-text"
              }`}
            >
              Trang chủ
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("products");
                onOpenProducts?.();
              }}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                activeTab === "products"
                  ? "bg-primary text-white"
                  : "hover:text-primary text-text"
              }`}
            >
              Sản phẩm
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("auctions");
                onOpenAuctions?.();
              }}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                activeTab === "auctions"
                  ? "bg-primary text-white"
                  : "hover:text-primary text-text"
              }`}
            >
              Đấu giá
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("promotions");
                onGoToPromotions?.();
              }}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                activeTab === "promotions"
                  ? "bg-primary text-white"
                  : "hover:text-primary text-text"
              }`}
            >
              Khuyến mãi
            </button>
            {isLoggedIn && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("orders");
                    onOpenOrders();
                  }}
                  className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                    activeTab === "orders"
                      ? "bg-primary text-white"
                      : "hover:text-primary text-text"
                  }`}
                >
                  Đơn hàng
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChat?.()}
                  className="relative rounded-md p-2 text-text transition-colors hover:bg-slate-100 hover:text-primary"
                  title={
                    unreadCount > 0
                      ? `Tin nhắn, ${unreadCount} chưa đọc`
                      : "Tin nhắn"
                  }
                  aria-label={
                    unreadCount > 0
                      ? `Tin nhắn, ${unreadCount} chưa đọc`
                      : "Tin nhắn"
                  }
                >
                  <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-bold leading-4 text-white">
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  )}
                </button>
              </>
            )}
          </nav>

          {/* Right action area */}
          <div className="relative flex shrink-0 items-center gap-1.5 sm:gap-3">
            <MobileMarketplaceMenu
              isOpen={mobileMenuOpen}
              isLoggedIn={isLoggedIn}
              activeTab={activeTab === "none" ? "home" : activeTab}
              onToggle={() => setMobileMenuOpen((open) => !open)}
              onNavigate={(tab) => {
                setActiveTab(tab);
                setMobileMenuOpen(false);
              }}
              onGoToHome={onGoToHome}
              onGoToLogin={onGoToLogin}
              onGoToRegister={onGoToRegister}
              onOpenProducts={onOpenProducts}
              onOpenAuctions={onOpenAuctions}
              onGoToPromotions={onGoToPromotions}
              onOpenOrders={onOpenOrders}
              onOpenChat={onOpenChat}
              chatUnreadCount={unreadCount}
            />

            {/* Cart Icon */}
            <button
              type="button"
              onClick={() => {
                setActiveTab("cart");
                onGoToCart?.();
              }}
              className="relative p-2 text-text-secondary hover:text-heading hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
              title="Giỏ hàng"
              aria-label={
                cartCount > 0 ? `Giỏ hàng, ${cartCount} sản phẩm` : "Giỏ hàng"
              }
            >
              <ShoppingCart className="w-5 h-5" />
              {cartCount > 0 && (
                <span
                  className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-danger text-white text-[10px] font-bold leading-4 text-center"
                  data-testid="cart-badge"
                >
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              )}
            </button>

            {!isLoggedIn ? (
              /* Guest Auth Buttons */
              <div className="hidden items-center gap-2 sm:flex">
                <button
                  type="button"
                  onClick={onGoToLogin}
                  className="px-3.5 py-1.5 text-sm font-semibold text-text hover:text-primary transition-colors cursor-pointer"
                >
                  Đăng nhập
                </button>
                <button
                  type="button"
                  onClick={onGoToRegister}
                  className="px-4 py-1.5 text-sm font-semibold text-white bg-primary hover:bg-primary-hover rounded-md transition-colors shadow-sm cursor-pointer"
                >
                  Tạo tài khoản
                </button>
              </div>
            ) : (
              <AccountMenu
                displayName={displayName}
                email={user?.email}
                initials={initials}
                onGoToProfile={onGoToProfile}
                hasSellerAccess={hasSellerAccess}
                onGoToSellerProducts={onGoToSellerProducts}
                onGoToAdmin={onGoToAdmin}
                onLogout={onLogout}
                notifications={notifications}
                onMarkNotificationRead={onMarkNotificationRead}
                onMarkAllNotificationsRead={onMarkAllNotificationsRead}
                onRemoveNotification={onRemoveNotification}
                onSelectNotification={onSelectNotification}
              />
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
