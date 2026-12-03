import React, { useEffect, useState } from "react";
import { Gauge, Lock, PencilLine } from "lucide-react";
import { getAdminUser } from "../../../api/adminApi";
import type { AdminUser } from "../../../types/adminType";
import { formatDateOnly, formatDateTime } from "../../../lib/format";
import { genderLabel } from "../../../utils/supportLabels";
import { describeApiError } from "../../../utils/supportMessages";
import { Button } from "../../ui/button";
import { AccountStatusBadge, RoleBadge } from "../SupportBadges";
import { SupportField, SupportModal } from "../SupportShell";
import { SupportStateBlock } from "../SupportStateBlock";

type SupportUserDetailModalProps = {
  user: AdminUser;
  canEdit: boolean;
  canViewReputation: boolean;
  onClose: () => void;
  onEdit: (user: AdminUser) => void;
  onViewReputation: (user: AdminUser) => void;
};

export function SupportUserDetailModal({
  user,
  canEdit,
  canViewReputation,
  onClose,
  onEdit,
  onViewReputation,
}: SupportUserDetailModalProps) {
  const [detail, setDetail] = useState<AdminUser>(user);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    getAdminUser(user.id)
      .then((result) => {
        if (active) setDetail(result);
      })
      .catch((requestError) => {
        if (active) {
          setError(
            describeApiError(
              requestError,
              "Không tải được thông tin chi tiết. Vui lòng thử lại.",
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
  }, [user.id, reloadToken]);

  const roles = detail.roles?.length ? detail.roles : ["BUYER"];

  return (
    <SupportModal
      title={detail.fullName}
      subtitle={detail.email}
      onClose={onClose}
      footer={
        <>
          {canViewReputation && (
            <Button
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={() => onViewReputation(detail)}
            >
              <Gauge className="h-3.5 w-3.5" />
              Xem uy tín
            </Button>
          )}
          {canEdit && (
            <Button
              size="sm"
              className="bg-sky-600 text-xs hover:bg-sky-700"
              onClick={() => onEdit(detail)}
            >
              <PencilLine className="h-3.5 w-3.5" />
              Cập nhật thông tin
            </Button>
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
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Trạng thái tài khoản
              </p>
              <div className="mt-1">
                <AccountStatusBadge status={detail.status} />
              </div>
            </div>
            <div className="border-l border-slate-200 pl-4">
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Vai trò
                <Lock className="h-3 w-3" />
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {roles.map((role) => (
                  <RoleBadge key={role} role={role} />
                ))}
              </div>
              <p className="mt-1 text-[10px] text-slate-400">
                Vai trò chỉ xem, không thể thay đổi tại đây
              </p>
            </div>
          </div>

          <section>
            <h4 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Thông tin liên hệ
            </h4>
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 p-4">
              <SupportField label="Họ và tên" value={detail.fullName} />
              <SupportField label="Email" value={detail.email} />
              <SupportField label="Số điện thoại" value={detail.phone} />
              <SupportField
                label="Giới tính"
                value={genderLabel(detail.gender)}
              />
              <SupportField
                label="Ngày sinh"
                value={formatDateOnly(detail.dateOfBirth)}
              />
              <SupportField
                label="Số giấy tờ"
                value={detail.identityNumber}
                mono
              />
              <SupportField label="Địa chỉ" value={detail.address} span />
            </dl>
          </section>

          <section>
            <h4 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Hoạt động tài khoản
            </h4>
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <SupportField
                label="Ngày tham gia"
                value={formatDateTime(detail.createdAt)}
              />
              <SupportField
                label="Đăng nhập gần nhất"
                value={formatDateTime(detail.lastLoginAt)}
              />
              <SupportField
                label="Cập nhật gần nhất"
                value={formatDateTime(detail.updatedAt)}
              />
              <SupportField label="Mã tài khoản" value={detail.id} mono />
            </dl>
          </section>
        </div>
      )}
    </SupportModal>
  );
}
