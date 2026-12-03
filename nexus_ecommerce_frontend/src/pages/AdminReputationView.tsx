import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { getAdminUser } from "../api/adminApi";
import type { AdminUser } from "../types/adminType";
import { AdminReputationPanel } from "../components/admin/reputation/AdminReputationPanel";
import { SupportUserPicker } from "../components/support/reputation/SupportUserPicker";
import {
  SupportCard,
  SupportSectionHeader,
} from "../components/support/SupportShell";

export function AdminReputationView({
  initialUserId,
}: {
  initialUserId?: string;
}) {
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);

  useEffect(() => {
    if (!initialUserId) return;
    getAdminUser(initialUserId)
      .then(setSelectedUser)
      .catch(() => undefined);
  }, [initialUserId]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <SupportSectionHeader
        icon={ShieldAlert}
        title="Quản lý uy tín người dùng"
        description="Theo dõi điểm uy tín, đánh giá và lịch sử xử lý của từng tài khoản."
      />
      <SupportCard
        title="Chọn người dùng"
        description="Tìm theo tên, email hoặc số điện thoại để xem hồ sơ uy tín."
      >
        <SupportUserPicker
          selectedUser={selectedUser}
          onSelect={setSelectedUser}
        />
      </SupportCard>
      {selectedUser ? (
        <AdminReputationPanel user={selectedUser} />
      ) : (
        <SupportCard title="Chưa chọn người dùng" description="">
          <p className="py-12 text-center text-sm text-slate-500">
            Chọn một người dùng để xem và xử lý thông tin uy tín.
          </p>
        </SupportCard>
      )}
    </div>
  );
}
