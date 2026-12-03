import React, { useEffect, useState } from "react";
import { Gauge, RefreshCw } from "lucide-react";
import { getAdminUser } from "../../../api/adminApi";
import { getUserReputationDetail } from "../../../api/supportApi";
import type { AdminUser } from "../../../types/adminType";
import type { ReputationDetail } from "../../../types/supportType";
import { describeApiError } from "../../../utils/supportMessages";
import { Button } from "../../ui/button";
import { AccountStatusBadge, RoleBadge } from "../SupportBadges";
import { SupportCard, SupportSectionHeader } from "../SupportShell";
import { SupportStateBlock } from "../SupportStateBlock";
import { ReputationPenaltiesTable } from "./ReputationPenaltiesTable";
import { ReputationRatingsTable } from "./ReputationRatingsTable";
import { ReputationScoreCard } from "./ReputationScoreCard";
import { SupportUserPicker } from "./SupportUserPicker";

type SupportReputationViewProps = {
  userId: string | null;
  onSelectUser: (userId: string) => void;
};

export function SupportReputationView({
  userId,
  onSelectUser,
}: SupportReputationViewProps) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [detail, setDetail] = useState<ReputationDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!userId) {
      setUser(null);
      setDetail(null);
      setError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([getAdminUser(userId), getUserReputationDetail(userId)])
      .then(([userResult, detailResult]) => {
        if (!active) return;
        setUser(userResult);
        setDetail(detailResult);
      })
      .catch((requestError) => {
        if (!active) return;
        setDetail(null);
        setError(
          describeApiError(
            requestError,
            "Không tải được dữ liệu uy tín. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, reloadToken]);

  return (
    <>
      <SupportSectionHeader
        icon={Gauge}
        title="Uy tín & Vi phạm"
        description="Xem điểm uy tín, cấp độ tin cậy, lịch sử giao dịch, đánh giá và các hình thức xử lý đã áp dụng cho người dùng."
        actions={
          userId ? (
            <Button
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={() => setReloadToken((token) => token + 1)}
              disabled={loading}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Làm mới
            </Button>
          ) : undefined
        }
      />

      <SupportUserPicker
        selectedUser={user}
        onSelect={(selected) => onSelectUser(selected.id)}
      />

      {!userId && (
        <SupportCard>
          <SupportStateBlock
            state="empty"
            title="Chưa chọn người dùng"
            description="Hãy tìm và chọn một người dùng ở trên để xem thông tin uy tín của họ."
          />
        </SupportCard>
      )}

      {userId && loading && (
        <SupportCard>
          <SupportStateBlock state="loading" />
        </SupportCard>
      )}

      {userId && !loading && error && (
        <SupportCard>
          <SupportStateBlock
            state="error"
            description={error}
            onRetry={() => setReloadToken((token) => token + 1)}
          />
        </SupportCard>
      )}

      {userId && !loading && !error && detail && (
        <div className="space-y-5">
          {user && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-900">
                  {user.fullName}
                </p>
                <p className="truncate text-xs text-slate-500">{user.email}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(user.roles?.length ? user.roles : ["BUYER"]).map((role) => (
                  <RoleBadge key={role} role={role} />
                ))}
                <AccountStatusBadge status={user.status} />
              </div>
            </div>
          )}

          <SupportCard
            title="Tổng quan uy tín"
            description="Điểm uy tín và kết quả giao dịch tổng hợp"
          >
            <ReputationScoreCard summary={detail.summary} />
          </SupportCard>

          <SupportCard
            title="Đánh giá đã nhận"
            description={`${detail.ratings.length} đánh giá từ các giao dịch và phiên đấu giá`}
          >
            <ReputationRatingsTable items={detail.ratings} />
          </SupportCard>

          <SupportCard
            title="Lịch sử xử lý vi phạm"
            description={`${detail.penalties.length} lần áp dụng hình thức xử lý`}
          >
            <ReputationPenaltiesTable items={detail.penalties} />
          </SupportCard>
        </div>
      )}
    </>
  );
}
