import { PromotionSection } from "./HomeContentSections";
import { AuctionSection } from "./AuctionSection";
import { CategorySection } from "./CategorySection";
import { HeroSection } from "./HeroSection";
import { ProductSection } from "./ProductSection";
import type { Voucher } from "../../types/commerceType";

type HomeSectionsProps = {
  activeCategoryFilter: string;
  selectedCategory: string | null;
  categories: Array<{ title: string; sub: string; icon: string; cat: string }>;
  availableCategories: string[];
  featuredProducts: Array<{
    id: string;
    tag: string;
    category: string;
    cat: string;
    name: string;
    rating: string;
    price: string;
    oldPrice?: string;
    image: string;
  }>;
  auctions: Array<{
    id: string;
    cat: string;
    name: string;
    price: string;
    bids: string;
    countdown: string;
    image: string;
  }>;
  vouchers: Voucher[];
  filteredProducts: HomeSectionsProps["featuredProducts"];
  onCategorySelect: (category: string) => void;
  onFilterChange: (category: string) => void;
  onGoToPromotions?: () => void;
  onOpenProducts?: () => void;
  onOpenProduct?: (id: string) => void;
  onOpenAuctions?: () => void;
  onOpenAuction?: (id: string) => void;
  onShowToast?: (message: string) => void;
};

export function HomeSections({
  activeCategoryFilter,
  selectedCategory,
  categories,
  auctions,
  vouchers,
  filteredProducts,
  availableCategories,
  onCategorySelect,
  onFilterChange,
  onGoToPromotions,
  onOpenProducts,
  onOpenProduct,
  onOpenAuctions,
  onOpenAuction,
}: HomeSectionsProps) {
  return (
    <div className="mx-auto max-w-[1400px] space-y-8 px-4 pt-6 md:px-8">
      <HeroSection
        onOpenProducts={onOpenProducts}
        onOpenAuctions={onOpenAuctions}
      />
      {categories.length > 0 && (
        <CategorySection
          categories={categories}
          selectedCategory={selectedCategory}
          onSelect={onCategorySelect}
        />
      )}
      <ProductSection
        products={filteredProducts}
        availableCategories={availableCategories}
        activeFilter={activeCategoryFilter}
        onFilterChange={onFilterChange}
        onOpenProducts={onOpenProducts}
        onOpenProduct={onOpenProduct}
      />
      {auctions.length > 0 && (
        <AuctionSection
          auctions={auctions}
          onOpenAuctions={onOpenAuctions}
          onOpenAuction={onOpenAuction}
        />
      )}
      {vouchers.length > 0 && (
        <PromotionSection
          vouchers={vouchers}
          onGoToPromotions={onGoToPromotions}
        />
      )}
    </div>
  );
}
