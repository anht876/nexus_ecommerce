import { Menu, X } from "lucide-react";

export type MarketplaceNavTab =
  | "home"
  | "products"
  | "auctions"
  | "promotions"
  | "orders"
  | "chat"
  | "cart"
  | "login"
  | "register";

interface MobileMarketplaceMenuProps {
  isOpen: boolean;
  isLoggedIn: boolean;
  activeTab: MarketplaceNavTab;
  onToggle: () => void;
  onNavigate: (tab: MarketplaceNavTab) => void;
  onGoToHome: () => void;
  onGoToLogin: () => void;
  onGoToRegister: () => void;
  onOpenProducts?: () => void;
  onOpenAuctions?: () => void;
  onGoToPromotions?: () => void;
  onOpenOrders: () => void;
  onOpenChat?: () => void;
  chatUnreadCount?: number;
}

export function MobileMarketplaceMenu({
  isOpen,
  isLoggedIn,
  activeTab,
  onToggle,
  onNavigate,
  onGoToHome,
  onGoToLogin,
  onGoToRegister,
  onOpenProducts,
  onOpenAuctions,
  onGoToPromotions,
  onOpenOrders,
  onOpenChat,
  chatUnreadCount = 0,
}: MobileMarketplaceMenuProps) {
  const items = [
    { tab: "home" as const, label: "Trang chủ", onClick: onGoToHome },
    { tab: "products" as const, label: "Sản phẩm", onClick: onOpenProducts },
    { tab: "auctions" as const, label: "Đấu giá", onClick: onOpenAuctions },
    {
      tab: "promotions" as const,
      label: "Khuyến mãi",
      onClick: onGoToPromotions,
    },
    ...(isLoggedIn
      ? [
          { tab: "orders" as const, label: "Đơn hàng", onClick: onOpenOrders },
          {
            tab: "chat" as const,
            label:
              chatUnreadCount > 0
                ? `Tin nhắn (${chatUnreadCount > 99 ? "99+" : chatUnreadCount})`
                : "Tin nhắn",
            onClick: onOpenChat,
          },
        ]
      : [
          { tab: "login" as const, label: "Đăng nhập", onClick: onGoToLogin },
          {
            tab: "register" as const,
            label: "Tạo tài khoản",
            onClick: onGoToRegister,
          },
        ]),
  ];

  return (
    <div className="relative sm:hidden">
      <button
        type="button"
        onClick={onToggle}
        className="rounded-full p-2 text-text-secondary transition-colors hover:bg-slate-100 hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={isOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"}
        aria-expanded={isOpen}
        aria-controls="mobile-marketplace-menu"
      >
        {isOpen ? (
          <X className="h-5 w-5" aria-hidden="true" />
        ) : (
          <Menu className="h-5 w-5" aria-hidden="true" />
        )}
      </button>

      {isOpen && (
        <nav
          id="mobile-marketplace-menu"
          aria-label="Menu điều hướng"
          className="fixed left-4 right-4 top-[4.5rem] z-50 max-h-[calc(100vh-5.5rem)] overflow-y-auto rounded-xl border border-border bg-white p-2 shadow-lg"
        >
          {items.map((item) => (
            <button
              key={item.tab}
              type="button"
              onClick={() => {
                onNavigate(item.tab);
                item.onClick?.();
              }}
              className={`flex w-full items-center rounded-lg px-4 py-3 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                activeTab === item.tab
                  ? "bg-primary text-white"
                  : "text-text hover:bg-primary-soft hover:text-primary"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
