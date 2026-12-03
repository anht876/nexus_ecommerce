import React, { useEffect, useState } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { getAdminUser } from "../../../api/adminApi";
import { getSellerApplication } from "../../../api/supportApi";
import type { SellerApplication } from "../../../types/supportType";
import { formatDateTime } from "../../../lib/format";
import { describeApiError } from "../../../utils/supportMessages";
import { Button } from "../../ui/button";
import { AccountStatusBadge, ApplicationStatusBadge } from "../SupportBadges";
import { SupportField, SupportModal } from "../SupportShell";
import { SupportStateBlock } from "../SupportStateBlock";

type SellerApplicationDetailModalProps = {
  application: SellerApplication;
  canReview: boolean;
  approving: boolean;
  onClose: () => void;
  onApprove: (application: SellerApplication) => void;
  onReject: (application: SellerApplication) => void;
};

export function SellerApplicationDetailModal({
  application,
  canReview,
  approving,
  onClose,
  onApprove,
  onReject,
}: SellerApplicationDetailModalProps) {
  const [detail, setDetail] = useState<SellerApplication>(application);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [applicantProfile, setApplicantProfile] = useState<{
    phone?: string;
    identityNumber?: string;
  } | null>(null);
  const [applicantProfileLoading, setApplicantProfileLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    getSellerApplication(application.id)
      .then((result) => {
        if (active) setDetail(result);
      })
      .catch((requestError) => {
        if (active) {
          setError(
            describeApiError(
              requestError,
              "Không tải được chi tiết hồ sơ. Vui lòng thử lại.",
            ),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [application.id, reloadToken]);

  useEffect(() => {
    setApplicantProfileLoading(true);
    getAdminUser(detail.applicant.id)
      .then((user) =>
        setApplicantProfile({
          phone: user.phone,
          identityNumber: user.identityNumber,
        }),
      )
      .catch(() => setApplicantProfile(null))
      .finally(() => setApplicantProfileLoading(false));
  }, [detail.applicant.id]);

  const isPending = detail.status === "PENDING";

  return (
    <SupportModal
      title={detail.shopName}
      subtitle={`Hồ sơ của ${detail.applicant?.fullName || "người dùng"}`}
      onClose={onClose}
      footer={
        <>
          {canReview && isPending && !loading && !error && (
            <>
              <Button
                size="sm"
                variant="destructive"
                className="text-xs"
                onClick={() => onReject(detail)}
                disabled={approving}
              >
                <XCircle className="h-3.5 w-3.5" />
                Từ chối
              </Button>
              <Button
                size="sm"
                className="bg-emerald-600 text-xs hover:bg-emerald-700"
                onClick={() => onApprove(detail)}
                disabled={approving}
              >
                {approving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Chấp thuận
              </Button>
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={onClose}
          >
            Đóng
          </Button>
        </>
      }
    >
      {loading && <SupportStateBlock state="loading" compact />}

      {!loading && error && (
        <SupportStateBlock
          state="error"
          description={error}
          onRetry={() => setReloadToken((token) => token + 1)}
          compact
        />
      )}

      {!loading && !error && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Tình trạng hồ sơ
              </p>
              <div className="mt-1">
                <ApplicationStatusBadge status={detail.status} />
              </div>
            </div>
            <div className="border-l border-slate-200 pl-4">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Tài khoản người đăng ký
              </p>
              <div className="mt-1">
                <AccountStatusBadge status={detail.applicant?.status} />
              </div>
            </div>
          </div>

          <section>
            <h4 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Thông tin gian hàng
            </h4>
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 p-4">
              <SupportField
                label="Tên gian hàng"
                value={detail.shopName}
                span
              />
              <SupportField
                label="Mô tả ngành hàng"
                value={detail.shopDescription}
                span
              />
            </dl>
          </section>

          <section>
            <h4 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Người đăng ký
            </h4>
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 p-4">
              <SupportField
                label="Họ và tên"
                value={detail.applicant?.fullName}
              />
              <SupportField label="Email" value={detail.applicant?.email} />
              <SupportField
                label="Số điện thoại"
                value={
                  applicantProfileLoading
                    ? "Đang tải..."
                    : applicantProfile?.phone
                }
              />
              <SupportField
                label="CCCD"
                value={
                  applicantProfileLoading
                    ? "Đang tải..."
                    : applicantProfile?.identityNumber
                }
                mono
              />
            </dl>
          </section>

          <section>
            <h4 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Quá trình xét duyệt
            </h4>
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <SupportField
                label="Ngày gửi hồ sơ"
                value={formatDateTime(detail.submittedAt)}
              />
              <SupportField
                label="Ngày xử lý"
                value={formatDateTime(detail.reviewedAt)}
              />
              <SupportField
                label="Lý do quyết định"
                value={detail.decisionReason}
                span
              />
            </dl>
          </section>

          {!isPending && (
            <p className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs text-slate-500">
              Hồ sơ này đã được xử lý nên không thể thay đổi quyết định.
            </p>
          )}
        </div>
      )}
    </SupportModal>
  );
}
