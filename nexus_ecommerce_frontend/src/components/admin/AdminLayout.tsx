import React, { useState } from "react";
import type { AuthView } from "../../types/appType";
import type { StoredUser } from "../../types/authType";
import {
  Users,
  Store,
  ChevronDown,
  LogOut,
  Menu,
  X,
  Layers,
  LayoutDashboard,
  ShieldAlert,
  Gavel,
  ClipboardList,
  Boxes,
} from "lucide-react";
import { SellerUpgradeNotificationCenter } from "../realtime/SellerUpgradeNotificationCenter";
import type { SellerUpgradeNotification } from "../../types/realtimeType";

interface AdminLayoutProps {
  currentPath: AuthView;
  currentUser: StoredUser | null;
  onNavigate: (path: AuthView, params?: any) => void;
  children: React.ReactNode;
  activeTab?:
    | "dashboard"
    | "users"
    | "reputation"
    | "auctions"
    | "orders"
    | "inventory"
    | "seller-applications"
    | "roles"
    | "categories";
  pendingSellerApplicationCount?: number | null;
  notifications?: SellerUpgradeNotification[];
  onMarkNotificationRead?: (notificationId: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onRemoveNotification?: (notificationId: string) => void;
  onSelectNotification?: (notification: SellerUpgradeNotification) => void;
  onLogout?: () => void;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  currentPath,
  currentUser,
  onNavigate,
  children,
  activeTab = "users",
  pendingSellerApplicationCount = null,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRemoveNotification,
  onSelectNotification,
  onLogout,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const displayName =
    currentUser?.fullName || currentUser?.email || "Quản trị viên";
  const roleLabel = currentUser?.roles?.join(" • ") || "Quản trị viên";
  const initials = displayName.slice(0, 2).toUpperCase();

  const navItems = [
    {
      title: "Dashboard & báo cáo",
      subtitle: "Tổng quan hoạt động toàn sàn",
      path: "admin-dashboard" as AuthView,
      alias: ["admin-dashboard"],
      icon: LayoutDashboard,
    },
    {
      title: "Quản lý người dùng",
      subtitle: "Danh sách thành viên & Điểm uy tín",
      path: "admin-users" as AuthView,
      alias: ["admin-users"],
      icon: Users,
    },
    {
      title: "Quản lý uy tín",
      subtitle: "Theo dõi và xử lý điểm uy tín",
      path: "admin-reputation" as AuthView,
      alias: ["admin-reputation"],
      icon: ShieldAlert,
    },
    {
      title: "Quản lý đấu giá",
      subtitle: "Theo dõi và hủy phiên đấu giá",
      path: "admin-auctions" as AuthView,
      alias: ["admin-auctions"],
      icon: Gavel,
    },
    {
      title: "Quản lý đơn hàng",
      subtitle: "Theo dõi và xử lý đơn toàn sàn",
      path: "admin-orders" as AuthView,
      alias: ["admin-orders"],
      icon: ClipboardList,
    },
    {
      title: "Quản lý tồn kho",
      subtitle: "Theo dõi và điều chỉnh số lượng SKU",
      path: "admin-inventory" as AuthView,
      alias: ["admin-inventory"],
      icon: Boxes,
    },
    {
      title: "Yêu cầu người bán",
      subtitle: "Xét duyệt đăng ký người bán",
      path: "admin-seller-applications" as AuthView,
      alias: ["admin-seller-applications"],
      icon: Store,
    },
    {
      title: "Quản lý danh mục",
      subtitle: "Danh mục sản phẩm toàn sàn",
      path: "admin-categories" as AuthView,
      alias: ["admin-categories"],
      icon: Layers,
    },
  ];

  return (
    <div className="min-h-screen bg-surface flex flex-col font-sans text-heading">
      {/* Top Bar for Admin Console */}
      <header className="sticky top-0 z-40 bg-heading text-white border-b border-slate-800 shadow-sm">
        <div className="flex items-center justify-between px-4 lg:px-8 py-3">
          {/* Left: Mobile trigger & Branding */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg"
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Menu className="w-5 h-5" />
              )}
            </button>

            <div
              onClick={() => onNavigate("admin-users")}
              className="flex items-center gap-2.5 cursor-pointer select-none"
            >
              <div className="h-9 w-9 overflow-hidden rounded-lg bg-white shadow-sm ring-2 ring-indigo-400/30">
                <img
                  src="/nexus-logo-transparent-1024.png"
                  alt="Nexus"
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold tracking-tight text-sm text-white">
                    NEXUS
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 bg-indigo-500/30 text-indigo-300 border border-indigo-500/40 font-bold rounded">
                    QUẢN TRỊ VIÊN
                  </span>
                </div>
                <span className="text-[10px] text-slate-400 font-medium tracking-wide">
                  Trang Quản trị & Vận hành Hệ thống
                </span>
              </div>
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-3">
            <SellerUpgradeNotificationCenter
              notifications={notifications}
              onMarkRead={onMarkNotificationRead ?? (() => undefined)}
              onMarkAllRead={onMarkAllNotificationsRead ?? (() => undefined)}
              onRemove={onRemoveNotification ?? (() => undefined)}
              onSelect={onSelectNotification ?? (() => undefined)}
              appearance="admin"
              emptyMessage="Yêu cầu đăng ký người bán mới sẽ xuất hiện tại đây."
            />
            {/* Admin User Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen(!userMenuOpen)}
                className="flex items-center gap-2 pl-2 pr-1.5 py-1 rounded-lg hover:bg-slate-800 transition-colors border border-slate-700 cursor-pointer"
              >
                <div className="w-7 h-7 rounded-md bg-gradient-to-br from-indigo-500 to-indigo-700 text-white font-extrabold text-xs flex items-center justify-center">
                  {initials}
                </div>
                <div className="hidden md:flex flex-col text-left">
                  <span className="text-xs font-bold text-white flex items-center gap-1">
                    {displayName}
                    <ChevronDown className="w-3 h-3 text-slate-400" />
                  </span>
                  <span className="text-[9px] text-emerald-400 font-medium">
                    {roleLabel}
                  </span>
                </div>
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 top-11 w-64 bg-white text-heading rounded-xl shadow-2xl border border-slate-200 p-3 z-50 animate-in fade-in zoom-in-95">
                  <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 mb-2">
                    <p className="text-xs font-bold text-slate-900">
                      {displayName}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {currentUser?.email || "Chưa cập nhật email"}
                    </p>
                    <span className="inline-block mt-1 text-[9px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                      {roleLabel}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs">
                    <button
                      onClick={() => {
                        setUserMenuOpen(false);
                        onNavigate("admin-users");
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-slate-100 font-medium flex items-center gap-2"
                    >
                      <Users className="w-3.5 h-3.5 text-slate-500" /> Quản lý
                      người dùng
                    </button>
                    <div className="pt-2 border-t border-slate-100">
                      <button
                        onClick={() => {
                          setUserMenuOpen(false);
                          onLogout?.();
                          onNavigate("home");
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded text-rose-600 hover:bg-rose-50 font-bold flex items-center gap-2"
                      >
                        <LogOut className="w-3.5 h-3.5" /> Đăng xuất quản trị
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Body with Sidebar */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex flex-col w-64 bg-white border-r border-slate-200 py-6 px-4 shrink-0 select-none">
          <nav className="space-y-1.5 flex-1">
            {navItems.map((item) => {
              const isActive =
                item.alias.includes(currentPath) ||
                (activeTab === "dashboard" &&
                  item.path.includes("dashboard")) ||
                (activeTab === "users" && item.path.includes("users")) ||
                (activeTab === "reputation" &&
                  item.path.includes("reputation")) ||
                (activeTab === "auctions" && item.path.includes("auctions")) ||
                (activeTab === "orders" && item.path.includes("orders")) ||
                (activeTab === "inventory" &&
                  item.path.includes("inventory")) ||
                (activeTab === "roles" && item.path.includes("roles")) ||
                (activeTab === "categories" &&
                  item.path.includes("categories")) ||
                (activeTab === "seller-applications" &&
                  item.path.includes("seller-applications"));

              const Icon = item.icon;
              return (
                <button
                  key={item.path}
                  onClick={() => onNavigate(item.path)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${
                    isActive
                      ? "bg-indigo-600 text-white shadow-sm shadow-indigo-200"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      className={`w-4 h-4 ${isActive ? "text-white" : "text-slate-500"}`}
                    />
                    <div className="flex flex-col text-left">
                      <span className="leading-tight">{item.title}</span>
                    </div>
                  </div>
                  {item.path === "admin-seller-applications" &&
                    pendingSellerApplicationCount !== null &&
                    pendingSellerApplicationCount > 0 && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isActive
                            ? "bg-white/20 text-white"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {pendingSellerApplicationCount}
                      </span>
                    )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Mobile Sidebar overlay */}
        {mobileMenuOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-black/40 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative w-72 bg-white h-full p-4 flex flex-col z-10 shadow-2xl">
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200">
                <span className="font-bold text-sm text-slate-900">
                  Menu Quản trị
                </span>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.path}
                      onClick={() => {
                        onNavigate(item.path);
                        setMobileMenuOpen(false);
                      }}
                      aria-current={
                        item.path === currentPath ? "page" : undefined
                      }
                      className="w-full text-left px-3 py-2.5 rounded-lg text-xs font-semibold flex items-center justify-between hover:bg-slate-100"
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4 text-indigo-600" />
                        <span>{item.title}</span>
                      </div>
                      {item.path === "admin-seller-applications" &&
                        pendingSellerApplicationCount !== null &&
                        pendingSellerApplicationCount > 0 && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            {pendingSellerApplicationCount}
                          </span>
                        )}
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>
        )}

        {/* Center Content View Area */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
