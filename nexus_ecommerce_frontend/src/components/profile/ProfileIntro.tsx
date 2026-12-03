import { Shield } from "lucide-react";
import type { ProfileTab } from "../../types/appType";

type ProfileIntroProps = {
  tab: ProfileTab;
};

/** Mỗi tab phải có tiêu đề riêng; dùng map để tab mới không rơi vào nhãn mặc định. */
const TAB_TITLES: Record<ProfileTab, string> = {
  info: "Thông tin tài khoản",
  password: "Đổi mật khẩu",
  reputation: "Điểm danh tiếng",
  wallet: "Ví của tôi",
  account: "Địa chỉ",
  "seller-registration": "Đăng ký người bán",
};

export function ProfileIntro({ tab }: ProfileIntroProps) {
  return (
    <>
      <div className="mb-6">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-info-surface border border-info-border rounded-md text-[11px] font-bold text-primary uppercase mb-1">
          <Shield className="w-3 h-3" /> Trung tâm kiểm soát cá nhân
        </div>
        <h1 className="text-2xl font-extrabold text-heading">
          Hồ sơ cá nhân — {TAB_TITLES[tab]}
        </h1>
        <p className="text-xs text-muted mt-1">
          Quản lý thông tin tài khoản và bảo vệ tài khoản Nexus của bạn.
        </p>
      </div>
    </>
  );
}
