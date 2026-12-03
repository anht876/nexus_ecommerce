import React, { useState } from "react";
import { ChevronDown, LogOut, Menu, X } from "lucide-react";
import type { AuthView } from "../../types/appType";
import type { StoredUser } from "../../types/authType";
import { SellerNavigation } from "./SellerNavigation";

type SellerLayoutProps = {
  currentPath: AuthView;
  currentUser: StoredUser | null;
  onNavigate: (path: AuthView) => void;
  onLogout?: () => void;
  children: React.ReactNode;
};

export function SellerLayout({
  currentPath,
  currentUser,
  onNavigate,
  onLogout,
  children,
}: SellerLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const displayName =
    currentUser?.fullName || currentUser?.email || "Người bán";
  const initials = displayName.slice(0, 2).toUpperCase();

  const navigate = (path: AuthView) => {
    setMobileMenuOpen(false);
    onNavigate(path);
  };

  const handleLogout = () => {
    setUserMenuOpen(false);
    onLogout?.();
    onNavigate("home");
  };

  return (
    <div className="flex min-h-screen min-w-0 flex-col bg-surface font-sans text-heading">
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-heading text-white shadow-sm">
        <div className="flex items-center justify-between gap-3 px-3 py-2.5 sm:px-4 lg:px-8 lg:py-3">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              className="lg:hidden p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg"
              aria-label={mobileMenuOpen ? "Đóng menu" : "Mở menu"}
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Menu className="w-5 h-5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => navigate("seller-dashboard")}
              className="flex min-w-0 cursor-pointer select-none items-center gap-2.5 text-left"
            >
              <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-white shadow-sm ring-2 ring-emerald-400/30">
                <img
                  src="/nexus-logo-transparent-1024.png"
                  alt="Nexus"
                  className="h-full w-full object-contain"
                />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="flex items-center gap-1.5">
                  <span className="text-sm font-extrabold tracking-tight text-white">
                    NEXUS
                  </span>
                  <span className="hidden rounded border border-emerald-500/40 bg-emerald-500/30 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 sm:inline">
                    NGƯỜI BÁN
                  </span>
                </span>
                <span className="hidden truncate text-[10px] font-medium tracking-wide text-slate-400 sm:block">
                  Kênh quản lý và vận hành cửa hàng
                </span>
              </span>
            </button>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen((open) => !open)}
              className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-700 py-1 pl-2 pr-1.5 transition-colors hover:bg-slate-800"
              aria-expanded={userMenuOpen}
            >
              <span className="w-7 h-7 rounded-md bg-gradient-to-br from-emerald-500 to-teal-700 text-white font-extrabold text-xs flex items-center justify-center">
                {initials}
              </span>
              <span className="hidden md:flex flex-col text-left">
                <span className="text-xs font-bold text-white flex items-center gap-1">
                  {displayName}
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </span>
                <span className="text-[9px] text-emerald-400 font-medium">
                  Kênh người bán
                </span>
              </span>
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 top-11 w-64 bg-white text-heading rounded-xl shadow-2xl border border-slate-200 p-3 z-50">
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 mb-2">
                  <p className="text-xs font-bold text-slate-900">
                    {displayName}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {currentUser?.email || "Chưa cập nhật email"}
                  </p>
                  <span className="inline-block mt-1 text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                    Người bán
                  </span>
                </div>
                <div className="space-y-1 text-xs">
                  <button
                    type="button"
                    onClick={() => navigate("profile")}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-slate-100 font-medium"
                  >
                    Tài khoản cá nhân
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate("home")}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-slate-100 font-medium"
                  >
                    Về trang mua sắm
                  </button>
                  <div className="pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full text-left px-2.5 py-1.5 rounded text-rose-600 hover:bg-rose-50 font-bold flex items-center gap-2"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Đăng xuất
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="relative mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 min-w-0">
        <aside className="hidden lg:flex flex-col w-64 bg-white border-r border-slate-200 py-6 px-4 shrink-0 select-none">
          <SellerNavigation currentPath={currentPath} onNavigate={navigate} />
        </aside>

        {mobileMenuOpen && (
          <>
            <button
              type="button"
              aria-label="Đóng menu"
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 top-[61px] z-30 bg-slate-900/40 lg:hidden"
            />
            <aside className="absolute inset-y-0 left-0 z-40 w-[min(18rem,calc(100vw-2rem))] border-r border-slate-200 bg-white px-4 py-6 shadow-xl lg:hidden">
              <SellerNavigation
                currentPath={currentPath}
                onNavigate={navigate}
              />
            </aside>
          </>
        )}

        <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
