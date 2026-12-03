import { Award, Lock, Shield, Store, User, Wallet } from "lucide-react";
import type { UserProfile } from "../../types/authType";
import type { ProfileTab } from "../../types/appType";

type ProfileSidebarProps = {
  profile: UserProfile | null;
  initials: string;
  tab: ProfileTab;
  onTabChange: (tab: ProfileTab) => void;
  maskIdentityNumber: (value?: string) => string;
};

export function ProfileSidebar({
  profile,
  initials,
  tab,
  onTabChange,
  maskIdentityNumber,
}: ProfileSidebarProps) {
  const selectTab = (nextTab: ProfileTab) => onTabChange(nextTab);

  return (
    <aside className="lg:col-span-4 space-y-4">
      <div className="bg-white rounded-2xl border border-border p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className="w-12 h-12 rounded-full bg-primary text-white font-black text-sm flex items-center justify-center">
              {initials}
            </div>
            <span className="absolute bottom-0 right-0 w-3 h-3 bg-success rounded-full border-2 border-white" />
          </div>
          <div className="min-w-0">
            <div className="font-extrabold text-sm text-heading truncate">
              {profile?.fullName || profile?.email || "Tài khoản Nexus"}
            </div>
            <span className="text-xs text-muted block truncate">
              {profile?.email || "Đang tải..."}
            </span>
            <span className="text-[11px] text-text-secondary font-medium block mt-0.5">
              ● Tài khoản người mua
            </span>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-surface text-xs text-text-secondary space-y-2">
          <div className="flex justify-between gap-3">
            <span>Số điện thoại</span>
            <strong className="text-heading">
              {profile?.phone || "Chưa cập nhật"}
            </strong>
          </div>
          <div className="flex justify-between gap-3">
            <span>Số CCCD</span>
            <strong className="text-heading">
              {maskIdentityNumber(profile?.identityNumber)}
            </strong>
          </div>
        </div>
      </div>
      <nav
        className="bg-white rounded-2xl border border-border p-3 shadow-sm"
        aria-label="Hồ sơ cá nhân"
      >
        <div className="px-3 py-2 text-[11px] font-bold text-muted uppercase tracking-wider">
          Hồ sơ cá nhân
        </div>
        <div className="space-y-1 text-xs">
          <TabButton active={tab === "info"} onClick={() => selectTab("info")}>
            <User className="w-4 h-4" /> Thông tin tài khoản
          </TabButton>
          <TabButton
            active={tab === "password"}
            onClick={() => selectTab("password")}
          >
            <Lock className="w-4 h-4" /> Đổi mật khẩu
          </TabButton>
          <TabButton
            active={tab === "reputation"}
            onClick={() => selectTab("reputation")}
          >
            <Award className="w-4 h-4" /> Điểm danh tiếng
          </TabButton>
          <TabButton
            active={tab === "wallet"}
            onClick={() => selectTab("wallet")}
          >
            <Wallet className="w-4 h-4" /> Ví của tôi
          </TabButton>
          <TabButton
            active={tab === "account"}
            onClick={() => selectTab("account")}
          >
            <Shield className="w-4 h-4" /> Địa chỉ
          </TabButton>
          <TabButton
            active={tab === "seller-registration"}
            onClick={() => selectTab("seller-registration")}
          >
            <Store className="w-4 h-4" /> Đăng ký người bán
          </TabButton>
        </div>
      </nav>
    </aside>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left font-medium ${active ? "bg-info-surface text-primary font-bold" : "text-text hover:bg-surface"}`}
    >
      {children}
    </button>
  );
}
