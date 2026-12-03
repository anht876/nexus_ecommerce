import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldAlert } from "lucide-react";
import { getUserReputationDetail } from "../../../api/supportApi";
import type { AdminUser } from "../../../types/adminType";
import type { ReputationDetail } from "../../../types/supportType";
import { describeApiError } from "../../../utils/supportMessages";
import { Button } from "../../ui/button";
import { SupportCard } from "../../support/SupportShell";
import { SupportStateBlock } from "../../support/SupportStateBlock";
import { ReputationPenaltiesTable } from "../../support/reputation/ReputationPenaltiesTable";
import { ReputationRatingsTable } from "../../support/reputation/ReputationRatingsTable";
import { ReputationScoreCard } from "../../support/reputation/ReputationScoreCard";
import {
  AdminReputationActionDialog,
  type ReputationAction,
} from "./AdminReputationActionDialog";

export function AdminReputationPanel({ user }: { user: AdminUser }) {
  const [detail, setDetail] = useState<ReputationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<ReputationAction | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getUserReputationDetail(user.id)
      .then(setDetail)
      .catch((requestError) => {
        setDetail(null);
        setError(
          describeApiError(
            requestError,
            "Không thể tải thông tin uy tín của người dùng.",
          ),
        );
      })
      .finally(() => setLoading(false));
  }, [user.id]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4 border-t border-slate-200 pt-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 font-bold text-slate-900">
            <ShieldAlert className="h-4 w-4 text-indigo-600" />
            Quản lý uy tín
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Xem lịch sử và thực hiện xử lý đối với tài khoản này.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAction("adjustment")}
          >
            Điều chỉnh điểm
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAction("penalty")}
          >
            Áp dụng xử lý
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={load}
            aria-label="Làm mới uy tín"
          >
            <RefreshCw className={loading ? "animate-spin" : ""} />
          </Button>
        </div>
      </div>

      {notice && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {notice}
        </p>
      )}
      {loading && (
        <SupportStateBlock state="loading" title="Đang tải uy tín..." />
      )}
      {!loading && error && (
        <div className="space-y-2">
          <SupportStateBlock
            state="error"
            title="Không thể tải dữ liệu"
            description={error}
          />
          <Button size="sm" variant="outline" onClick={load}>
            Thử lại
          </Button>
        </div>
      )}
      {!loading && !error && detail && (
        <div className="space-y-4">
          <SupportCard title="Tổng quan" description="Điểm uy tín hiện tại">
            <ReputationScoreCard summary={detail.summary} />
          </SupportCard>
          <SupportCard
            title="Đánh giá đã nhận"
            description={`${detail.ratings.length} đánh giá`}
          >
            <ReputationRatingsTable items={detail.ratings} />
          </SupportCard>
          <SupportCard
            title="Lịch sử xử lý"
            description={`${detail.penalties.length} lần xử lý`}
          >
            <ReputationPenaltiesTable items={detail.penalties} />
          </SupportCard>
        </div>
      )}

      <AdminReputationActionDialog
        user={user}
        action={action}
        onClose={() => setAction(null)}
        onSuccess={(message) => {
          setNotice(message);
          load();
        }}
        onError={setError}
        onUpdated={() => undefined}
      />
    </div>
  );
}
