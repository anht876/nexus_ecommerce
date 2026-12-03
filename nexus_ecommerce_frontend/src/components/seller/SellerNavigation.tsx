import {
  Gavel,
  LayoutDashboard,
  Package,
  ShoppingBag,
  Star,
} from "lucide-react";
import type { AuthView } from "../../types/appType";

type SellerNavItem = {
  title: string;
  subtitle: string;
  icon: typeof Package;
  path?: AuthView;
};

const navItems: SellerNavItem[] = [
  {
    title: "Tổng quan",
    subtitle: "Hiệu quả kinh doanh",
    icon: LayoutDashboard,
    path: "seller-dashboard",
  },
  {
    title: "Đơn hàng",
    subtitle: "Đơn hàng của shop",
    icon: ShoppingBag,
    path: "seller-orders",
  },
  {
    title: "Quản lý sản phẩm",
    subtitle: "Sản phẩm, SKU và hình ảnh",
    icon: Package,
    path: "seller-products",
  },
  {
    title: "Tồn kho",
    subtitle: "Theo dõi hàng tại kho",
    icon: Package,
    path: "seller-inventory",
  },
  {
    title: "Đấu giá",
    subtitle: "Phiên đấu giá của shop",
    icon: Gavel,
    path: "seller-auctions",
  },
  {
    title: "Uy tín",
    subtitle: "Điểm và đánh giá",
    icon: Star,
    path: "seller-reputation",
  },
];

export function SellerNavigation({
  currentPath,
  onNavigate,
}: {
  currentPath: AuthView;
  onNavigate: (path: AuthView) => void;
}) {
  return (
    <nav className="flex-1 space-y-1.5" aria-label="Menu người bán">
      <p className="px-2.5 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
        Khu vực người bán
      </p>
      {navItems.map((item) => {
        const active = item.path === currentPath;
        const Icon = item.icon;

        return (
          <button
            key={item.title}
            type="button"
            onClick={() => item.path && onNavigate(item.path)}
            disabled={!item.path}
            className={`group flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors ${
              active
                ? "border border-emerald-100 bg-emerald-50 text-emerald-800"
                : item.path
                  ? "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  : "cursor-not-allowed text-slate-400"
            }`}
            aria-current={active ? "page" : undefined}
          >
            <Icon
              className={`h-5 w-5 shrink-0 ${
                active
                  ? "text-emerald-600"
                  : item.path
                    ? "text-slate-400 group-hover:text-slate-600"
                    : "text-slate-300"
              }`}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-bold">
                {item.title}
              </span>
              <span className="block truncate text-[10px] opacity-70">
                {item.subtitle}
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}
