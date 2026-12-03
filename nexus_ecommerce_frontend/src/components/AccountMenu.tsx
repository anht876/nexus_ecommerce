import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, ShieldCheck, Store, User, X } from "lucide-react";
import { getSellerUpgradeRequests } from "../api/accountApi";
import { SELLER_UPGRADE_STATUS_EVENT } from "../hooks/useSellerUpgradePolling";
import {
  hasAdminAccess,
  hasSellerAccess as hasStoredSellerAccess,
  setSellerAccess,
} from "../store/authStorage";
import type { ProfileTab } from "../types/appType";
import { SellerUpgradeNotificationCenter } from "./realtime/SellerUpgradeNotificationCenter";
import type { SellerUpgradeNotification } from "../types/realtimeType";

type AccountMenuProps = {
  displayName: string;
  email?: string;
  initials: string;
  onGoToProfile: (tab?: ProfileTab) => void;
  hasSellerAccess?: boolean;
  onGoToSellerProducts?: () => void;
  onGoToAdmin?: () => void;
  onLogout: () => void;
  notifications?: SellerUpgradeNotification[];
  onMarkNotificationRead?: (notificationId: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onRemoveNotification?: (notificationId: string) => void;
  onSelectNotification?: (notification: SellerUpgradeNotification) => void;
};

export function AccountMenu({
  displayName,
  email,
  initials,
  onGoToProfile,
  hasSellerAccess,
  onGoToSellerProducts,
  onGoToAdmin,
  onLogout,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRemoveNotification,
  onSelectNotification,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [submenuOpen, setSubmenuOpen] = useState(false);
  const [sellerAccess, setSellerAccessState] = useState(
    () => hasStoredSellerAccess() || hasSellerAccess === true,
  );
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const loadSellerAccess = () => {
      getSellerUpgradeRequests()
        .then((result) => {
          const approved =
            hasSellerAccess === true ||
            result.items.some((request) => request.status === "APPROVED");
          setSellerAccess(approved);
          setSellerAccessState(approved);
        })
        .catch(() => setSellerAccessState(hasStoredSellerAccess()));
    };

    loadSellerAccess();
    window.addEventListener(SELLER_UPGRADE_STATUS_EVENT, loadSellerAccess);
    return () =>
      window.removeEventListener(SELLER_UPGRADE_STATUS_EVENT, loadSellerAccess);
  }, [hasSellerAccess]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const openProfile = (tab: ProfileTab) => {
    setOpen(false);
    onGoToProfile(tab);
  };

  return (
    <>
      <SellerUpgradeNotificationCenter
        notifications={notifications}
        onMarkRead={onMarkNotificationRead ?? (() => undefined)}
        onMarkAllRead={onMarkAllNotificationsRead ?? (() => undefined)}
        onRemove={onRemoveNotification ?? (() => undefined)}
        onSelect={onSelectNotification ?? (() => undefined)}
      />
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-2 pl-2 pr-1 py-1 rounded-full hover:bg-slate-100 transition-colors border border-border cursor-pointer"
        >
          <div className="w-8 h-8 rounded-full bg-primary text-white font-bold text-xs flex items-center justify-center shadow-xs">
            {initials}
          </div>
          <span className="hidden lg:flex items-center text-left pr-1 text-xs font-bold text-heading gap-1">
            {displayName}
            <ChevronDown
              className={`w-3.5 h-3.5 text-muted transition-transform ${open ? "rotate-180" : ""}`}
            />
          </span>
        </button>
        {open && (
          <div className="absolute right-0 top-12 w-80 bg-white rounded-2xl shadow-2xl border border-border p-3.5 z-50 font-sans">
            <div className="p-3 bg-page rounded-xl border border-border mb-2.5">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="relative shrink-0">
                    <div className="w-10 h-10 rounded-full bg-primary text-white font-bold text-sm flex items-center justify-center shadow-xs">
                      {initials}
                    </div>
                    <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-success rounded-full ring-2 ring-white" />
                  </div>
                  <div>
                    <span className="text-sm font-bold text-heading">
                      {displayName}
                    </span>
                    <span className="text-xs text-muted block">
                      {email || "Chưa có email"}
                    </span>
                    <span className="text-[11px] text-text-secondary font-medium block mt-0.5">
                      ● Tài khoản người mua
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-subtle hover:text-text p-0.5 cursor-pointer transition-colors"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="space-y-0.5 text-xs text-slate-dark">
              <button
                type="button"
                onClick={() => setSubmenuOpen((value) => !value)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-slate-100 font-medium cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <User className="w-4 h-4 text-muted" /> Hồ sơ cá nhân
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-subtle transition-transform ${submenuOpen ? "rotate-180" : ""}`}
                />
              </button>
              {submenuOpen && (
                <div className="pl-8 pr-2 py-1.5 space-y-1 bg-slate-50 rounded-lg my-1 text-[11px] text-text-secondary">
                  <button
                    type="button"
                    onClick={() => openProfile("info")}
                    className="w-full text-left py-1 hover:text-primary cursor-pointer"
                  >
                    Thông tin tài khoản (Họ tên, CCCD)
                  </button>
                  <button
                    type="button"
                    onClick={() => openProfile("password")}
                    className="w-full text-left py-1 hover:text-primary cursor-pointer"
                  >
                    Đổi mật khẩu
                  </button>
                  <div className="py-1">Tuỳ chọn thông báo</div>
                  <button
                    type="button"
                    onClick={() => openProfile("account")}
                    className="w-full text-left py-1 hover:text-primary cursor-pointer"
                  >
                    Địa chỉ giao hàng
                  </button>
                  <button
                    type="button"
                    onClick={() => openProfile("reputation")}
                    className="w-full text-left py-1 hover:text-primary cursor-pointer"
                  >
                    Điểm danh tiếng
                  </button>
                  <button
                    type="button"
                    onClick={() => openProfile("wallet")}
                    className="w-full text-left py-1 hover:text-primary cursor-pointer"
                  >
                    Ví của tôi
                  </button>
                </div>
              )}
              {sellerAccess ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onGoToSellerProducts?.();
                  }}
                  className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 font-semibold text-primary transition-colors hover:bg-info-surface"
                >
                  <Store className="h-4 w-4" />
                  <span>Kênh Người Bán</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openProfile("seller-registration")}
                  className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 font-medium text-slate-dark transition-colors hover:bg-slate-100"
                >
                  <Store className="h-4 w-4 text-muted" />
                  <span>Đăng ký người bán</span>
                </button>
              )}
              {hasAdminAccess() && onGoToAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onGoToAdmin();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-indigo-50 text-primary font-semibold cursor-pointer transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Chuyển sang trang quản trị</span>
                </button>
              )}
              <div className="pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onLogout();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-danger hover:bg-red-50 rounded-lg font-semibold cursor-pointer transition-colors"
                >
                  <LogOut className="w-4 h-4 text-danger" />
                  <span>Đăng xuất tài khoản</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
