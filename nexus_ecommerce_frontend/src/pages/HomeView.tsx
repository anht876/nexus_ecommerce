import React, { useEffect, useMemo, useState } from "react";
import { HomeHeader } from "../components/HomeHeader";
import { HomeSections } from "../components/home/HomeSections";
import type { StoredUser } from "../types/authType";
import type { ProfileTab } from "../types/appType";
import { listAuctions } from "../api/auctionApi";
import { listCategories } from "../api/categoryApi";
import { getProductById, listProducts } from "../api/productApi";
import { formatDateTime, formatVnd } from "../lib/format";
import type { SellerUpgradeNotification } from "../types/realtimeType";
import { useVouchers } from "../hooks/useVouchers";

const categoryIcons = ["🎧", "👚", "🏺", "⌚", "🏃", "📷"];

function categoryIcon(name: string) {
  const index = Array.from(name).reduce(
    (total, character) => total + character.charCodeAt(0),
    0,
  );
  return categoryIcons[index % categoryIcons.length];
}

function formatAuctionEnd(value: string) {
  const formatted = formatDateTime(value);
  return formatted ? `Kết thúc ${formatted}` : "";
}

interface HomeViewProps {
  isLoggedIn: boolean;
  user: StoredUser | null;
  onGoToLogin: () => void;
  onGoToRegister: () => void;
  onGoToProfile: (tab?: ProfileTab) => void;
  onGoToSellerProducts?: () => void;
  onGoToAdmin?: () => void;
  onGoToHome: () => void;
  onLogout: () => void;
  onGoToPromotions?: () => void;
  onGoToCart?: () => void;
  onOpenProducts?: () => void;
  onOpenProduct?: (id: string) => void;
  onOpenAuctions?: () => void;
  onOpenOrders: () => void;
  onOpenChat?: () => void;
  onOpenAuction?: (id: string) => void;
  onShowToast?: (message: string) => void;
  notifications?: SellerUpgradeNotification[];
  onMarkNotificationRead?: (notificationId: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onRemoveNotification?: (notificationId: string) => void;
  onSelectNotification?: (notification: SellerUpgradeNotification) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  isLoggedIn,
  user,
  onGoToLogin,
  onGoToRegister,
  onGoToProfile,
  onGoToSellerProducts,
  onGoToAdmin,
  onGoToHome,
  onLogout,
  onGoToPromotions,
  onGoToCart,
  onOpenProducts,
  onOpenProduct,
  onOpenAuctions,
  onOpenOrders,
  onOpenChat,
  onOpenAuction,
  onShowToast,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRemoveNotification,
  onSelectNotification,
}) => {
  const [activeCategoryFilter, setActiveCategoryFilter] = useState("Tất cả");
  const { vouchers } = useVouchers();
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const [categories, setCategories] = useState<
    Array<{ title: string; sub: string; icon: string; cat: string }>
  >([]);
  const [featuredProducts, setFeaturedProducts] = useState<
    Array<{
      id: string;
      tag: string;
      category: string;
      cat: string;
      name: string;
      rating: string;
      price: string;
      oldPrice?: string;
      image: string;
    }>
  >([]);
  const [auctions, setAuctions] = useState<
    Array<{
      id: string;
      cat: string;
      name: string;
      price: string;
      bids: string;
      countdown: string;
      image: string;
    }>
  >([]);

  useEffect(() => {
    let active = true;

    listProducts({ page: 1, limit: 8, sort: "best-selling" })
      .then((result) => {
        if (!active) return;
        setFeaturedProducts(
          result.items.map((product) => ({
            id: product.id,
            tag: product.tag,
            category: product.category,
            cat: [product.category, product.brand].filter(Boolean).join(" • "),
            name: product.name,
            rating:
              product.rating > 0
                ? `${product.rating.toFixed(1)} (${product.reviewCount})`
                : "Chưa có đánh giá",
            price: formatVnd(product.price),
            oldPrice: product.oldPrice
              ? formatVnd(product.oldPrice)
              : undefined,
            image: product.images[0] || "",
          })),
        );
      })
      .catch(() => {
        if (active) setFeaturedProducts([]);
      });

    listCategories({ page: 1, limit: 6 })
      .then((result) => {
        if (!active) return;
        setCategories(
          result.data.map((category) => ({
            title: category.name,
            sub: category.description || `${category.productCount} sản phẩm`,
            icon: categoryIcon(category.name),
            cat: category.id,
          })),
        );
      })
      .catch(() => {
        if (active) setCategories([]);
      });

    listAuctions({ status: "ACTIVE", page: 1, limit: 3 })
      .then((result) => {
        const activeAuctions = result.data.filter(
          (auction) => auction.status === "ACTIVE",
        );
        return Promise.all(
          activeAuctions.map((auction) =>
            getProductById(auction.productId)
              .then((product) => ({ auction, product }))
              .catch(() => null),
          ),
        );
      })
      .then((items) => {
        if (!active) return;
        setAuctions(
          items.flatMap((item) => {
            if (!item) return [];
            const { auction, product } = item;
            return [
              {
                id: auction.id,
                cat: product.category || auction.auctionCode || "Phiên đấu giá",
                name: product.name,
                price: formatVnd(auction.currentHighestBid),
                bids: `Bước giá ${formatVnd(auction.bidIncrement)}`,
                countdown: formatAuctionEnd(auction.endAt),
                image: product.images[0] || "",
              },
            ];
          }),
        );
      })
      .catch(() => {
        if (active) setAuctions([]);
      });

    return () => {
      active = false;
    };
  }, []);

  const availableCategories = useMemo(
    () =>
      Array.from(
        new Set(
          featuredProducts.map((product) => product.category).filter(Boolean),
        ),
      ),
    [featuredProducts],
  );

  const filteredProducts =
    activeCategoryFilter === "Tất cả"
      ? featuredProducts
      : featuredProducts.filter(
          (product) => product.category === activeCategoryFilter,
        );
  const displayedProducts = filteredProducts.slice(
    0,
    activeCategoryFilter === "Tất cả" ? 4 : 2,
  );

  return (
    <div className="min-h-screen bg-page pb-16 font-sans">
      {/* Header component */}
      <HomeHeader
        isLoggedIn={isLoggedIn}
        user={user}
        onGoToHome={onGoToHome}
        onGoToLogin={onGoToLogin}
        onGoToRegister={onGoToRegister}
        onGoToProfile={onGoToProfile}
        onGoToSellerProducts={onGoToSellerProducts}
        onGoToAdmin={onGoToAdmin}
        onLogout={onLogout}
        onGoToPromotions={onGoToPromotions}
        onGoToCart={onGoToCart}
        onOpenProducts={onOpenProducts}
        onOpenAuctions={onOpenAuctions}
        onOpenOrders={onOpenOrders}
        onOpenChat={onOpenChat}
        notifications={notifications}
        onMarkNotificationRead={onMarkNotificationRead}
        onMarkAllNotificationsRead={onMarkAllNotificationsRead}
        onRemoveNotification={onRemoveNotification}
        onSelectNotification={onSelectNotification}
      />

      <HomeSections
        activeCategoryFilter={activeCategoryFilter}
        selectedCategory={selectedCategory}
        categories={categories}
        featuredProducts={featuredProducts}
        availableCategories={availableCategories}
        auctions={auctions}
        vouchers={vouchers}
        filteredProducts={displayedProducts}
        onCategorySelect={(category) =>
          setSelectedCategory(selectedCategory === category ? null : category)
        }
        onFilterChange={setActiveCategoryFilter}
        onGoToPromotions={onGoToPromotions}
        onOpenProducts={onOpenProducts}
        onOpenProduct={onOpenProduct}
        onOpenAuctions={onOpenAuctions}
        onOpenAuction={onOpenAuction}
        onShowToast={onShowToast}
      />
    </div>
  );
};
