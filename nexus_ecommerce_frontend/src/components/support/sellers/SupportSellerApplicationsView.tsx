import React, { useEffect, useState } from "react";
import { RefreshCw, Store } from "lucide-react";
import {
  approveSellerApplication,
  listSellerApplications,
  rejectSellerApplication,
} from "../../../api/supportApi";
import type {
  SellerApplication,
  SellerApplicationStatus,
} from "../../../types/supportType";
import type {
  RealtimeEventFrame,
  RealtimeStatus,
} from "../../../types/realtimeType";
import { replaceAdminListParams } from "../../../utils/routeUtils";
import {
  describeApiError,
  isSellerApplicationRace,
} from "../../../utils/supportMessages";
import { hasPrivilege } from "../../../utils/tokenUtils";
import { Button } from "../../ui/button";
import { SupportCard, SupportSectionHeader } from "../SupportShell";
import { SupportPagination } from "../SupportPagination";
import { SupportStateBlock } from "../SupportStateBlock";
import { SellerApplicationDetailModal } from "./SellerApplicationDetailModal";
import { SellerApplicationTable } from "./SellerApplicationTable";
import { SellerRejectDialog } from "./SellerRejectDialog";
import { useSellerApplicationRealtime } from "../../../hooks/useSellerApplicationRealtime";
import { RealtimeStatus as RealtimeStatusBanner } from "../../realtime/RealtimeStatus";
type SupportSellerApplicationsViewProps = {
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onPendingCountRefresh?: () => void;
  realtimeEnabled?: boolean;
  realtimeStatus?: RealtimeStatus;
  onNewRequest?: (event: RealtimeEventFrame["event"]) => void;
  initialStatus?: SellerApplicationStatus;
  initialPage?: number;
  initialLimit?: number;
  heading?: string;
  description?: string;
};
const statusTabs: Array<{ value: SellerApplicationStatus; label: string }> = [
  { value: "PENDING", label: "Chờ xét duyệt" },
  { value: "APPROVED", label: "Đã chấp thuận" },
  { value: "REJECTED", label: "Đã từ chối" },
  { value: "CANCELLED", label: "Người dùng đã hủy" },
];
export function SupportSellerApplicationsView({
  onSuccess,
  onError,
  onPendingCountRefresh,
  realtimeEnabled = false,
  realtimeStatus: parentRealtimeStatus,
  onNewRequest,
  initialStatus = "PENDING",
  initialPage = 1,
  initialLimit = 10,
  heading = "Hồ sơ đăng ký người bán",
  description = "Xem xét các yêu cầu mở gian hàng, chấp thuận hồ sơ đạt yêu cầu hoặc từ chối kèm lý do cụ thể để người dùng bổ sung.",
}: SupportSellerApplicationsViewProps) {
  const [status, setStatus] = useState<SellerApplicationStatus>(initialStatus);
  const [page, setPage] = useState(initialPage);
  const [limit, setLimit] = useState(initialLimit);
  const [items, setItems] = useState<SellerApplication[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [detail, setDetail] = useState<SellerApplication | null>(null);
  const [rejecting, setRejecting] = useState<SellerApplication | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const canReview = hasPrivilege("SELLER_APPLICATION.REVIEW");
  const nestedRealtimeStatus = useSellerApplicationRealtime({
    enabled: realtimeEnabled,
    onReload: () => {
      setReloadToken((value) => value + 1);
      onPendingCountRefresh?.();
    },
    onNewRequest: (event) => {
      onSuccess("Có hồ sơ đăng ký người bán mới.");
      onNewRequest?.(event);
    },
  });
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listSellerApplications(status, page, limit)
      .then((result) => {
        if (!active) return;
        setItems(result.items || []);
        setTotal(result.pagination?.total ?? 0);
        setTotalPages(result.pagination?.totalPages ?? 1);
      })
      .catch((requestError) => {
        if (!active) return;
        setItems([]);
        setTotal(0);
        setTotalPages(1);
        setError(
          describeApiError(
            requestError,
            "Không tải được danh sách hồ sơ. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [status, page, limit, reloadToken]);
  const reload = () => setReloadToken((token) => token + 1);
  const updateListRoute = (
    next: Partial<{
      sellerStatus: SellerApplicationStatus;
      sellerPage: number;
      sellerLimit: number;
    }>,
  ) => {
    replaceAdminListParams(next);
  };
  const refreshAfterMutation = () => {
    reload();
    onPendingCountRefresh?.();
  };
  const handleApprove = (application: SellerApplication) => {
    setSubmitting(true);
    approveSellerApplication(application.id)
      .then(() => {
        onSuccess(
          `Đã chấp thuận gian hàng "${application.shopName}" và cấp quyền bán hàng.`,
        );
        setDetail(null);
        refreshAfterMutation();
      })
      .catch((requestError) => {
        onError(
          describeApiError(
            requestError,
            "Không chấp thuận được hồ sơ. Vui lòng thử lại.",
          ),
        );
        if (isSellerApplicationRace(requestError)) {
          reload();
          onPendingCountRefresh?.();
        }
      })
      .finally(() => setSubmitting(false));
  };
  const handleReject = (application: SellerApplication, reason: string) => {
    setSubmitting(true);
    rejectSellerApplication(application.id, reason)
      .then(() => {
        onSuccess(`Đã từ chối hồ sơ "${application.shopName}".`);
        setRejecting(null);
        setDetail(null);
        refreshAfterMutation();
      })
      .catch((requestError) => {
        onError(
          describeApiError(
            requestError,
            "Không từ chối được hồ sơ. Vui lòng thử lại.",
          ),
        );
        if (isSellerApplicationRace(requestError)) {
          reload();
          onPendingCountRefresh?.();
        }
      })
      .finally(() => setSubmitting(false));
  };
  const realtimeStatus = parentRealtimeStatus ?? nestedRealtimeStatus;

  return (
    <>
      <SupportSectionHeader
        icon={Store}
        title={heading}
        description={description}
        actions={
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={reload}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Làm mới
          </Button>
        }
      />
      <RealtimeStatusBanner status={realtimeStatus} actor="ADMIN" />
      <div
        role="tablist"
        aria-label="Lọc theo tình trạng hồ sơ"
        className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs"
      >
        {statusTabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={status === tab.value}
            onClick={() => {
              setStatus(tab.value);
              setPage(1);
              updateListRoute({
                sellerStatus: tab.value,
                sellerPage: 1,
                sellerLimit: limit,
              });
            }}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
              status === tab.value
                ? "bg-sky-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <SupportCard>
        {loading && <SupportStateBlock state="loading" />}
        {!loading && error && (
          <SupportStateBlock
            state="error"
            description={error}
            onRetry={reload}
          />
        )}
        {!loading && !error && items.length === 0 && (
          <SupportStateBlock
            state="empty"
            title="Không có hồ sơ nào"
            description={
              status === "PENDING"
                ? "Hiện chưa có hồ sơ nào đang chờ xét duyệt."
                : "Không có hồ sơ nào ở tình trạng này."
            }
          />
        )}
        {!loading && !error && items.length > 0 && (
          <>
            <SellerApplicationTable
              items={items}
              status={status}
              onOpenDetail={setDetail}
            />
            <SupportPagination
              page={page}
              totalPages={totalPages}
              total={total}
              limit={limit}
              onPageChange={(next) => {
                setPage(next);
                updateListRoute({ sellerPage: next });
              }}
              onLimitChange={(next) => {
                setLimit(next);
                setPage(1);
                updateListRoute({ sellerLimit: next, sellerPage: 1 });
              }}
            />
          </>
        )}
      </SupportCard>
      {detail && !rejecting && (
        <SellerApplicationDetailModal
          application={detail}
          canReview={canReview}
          approving={submitting}
          onClose={() => setDetail(null)}
          onApprove={handleApprove}
          onReject={setRejecting}
        />
      )}
      {rejecting && (
        <SellerRejectDialog
          shopName={rejecting.shopName}
          applicantName={rejecting.applicant?.fullName || "người dùng"}
          submitting={submitting}
          onCancel={() => setRejecting(null)}
          onConfirm={(reason) => handleReject(rejecting, reason)}
        />
      )}
    </>
  );
}
