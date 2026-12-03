import React, { useEffect, useState } from "react";
import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import { getAdminUser, updateAdminUser } from "../../../api/adminApi";
import type { AdminUser } from "../../../types/adminType";
import type { SupportAccountStatus } from "../../../types/supportType";
import { toDateInputValue } from "../../../lib/format";
import { describeApiError } from "../../../utils/supportMessages";
import { Button } from "../../ui/button";
import { AccountStatusBadge } from "../SupportBadges";
import { SupportModal } from "../SupportShell";
import { SupportStateBlock } from "../SupportStateBlock";

type SupportUserStatusModalProps = {
  user: AdminUser;
  onClose: () => void;
  onSaved: (user: AdminUser) => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

const statusOptions: Array<{
  value: SupportAccountStatus;
  label: string;
  hint: string;
}> = [
  {
    value: "ACTIVE",
    label: "Đang hoạt động",
    hint: "Người dùng sử dụng đầy đủ các tính năng.",
  },
  {
    value: "INACTIVE",
    label: "Ngừng hoạt động",
    hint: "Tài khoản tạm dừng, người dùng không thể đăng nhập.",
  },
  {
    value: "SUSPENDED",
    label: "Tạm khóa",
    hint: "Khóa tài khoản do vi phạm, cần quản trị viên mở lại.",
  },
];

export function SupportUserStatusModal({
  user,
  onClose,
  onSaved,
  onSuccess,
  onError,
}: SupportUserStatusModalProps) {
  const [detail, setDetail] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [status, setStatus] = useState<SupportAccountStatus>(
    (user.status as SupportAccountStatus) || "ACTIVE",
  );
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    getAdminUser(user.id)
      .then((result) => {
        if (!active) return;
        setDetail(result);
        setStatus((result.status as SupportAccountStatus) || "ACTIVE");
      })
      .catch((requestError) => {
        if (active) {
          setLoadError(
            describeApiError(
              requestError,
              "Không tải được thông tin tài khoản. Vui lòng thử lại.",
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

  const isBlocking = status === "SUSPENDED" || status === "INACTIVE";
  const unchanged = detail?.status === status;

  const applyChange = () => {
    if (!detail) return;
    const dateOfBirth = toDateInputValue(detail.dateOfBirth);

    if (!detail.fullName || !detail.email || !dateOfBirth || !detail.address) {
      onError(
        "Tài khoản này còn thiếu thông tin bắt buộc nên chưa thể đổi trạng thái. Vui lòng cập nhật thông tin trước.",
      );
      return;
    }

    const payload = {
      fullName: detail.fullName,
      email: detail.email,
      gender: detail.gender || "UNSPECIFIED",
      dateOfBirth,
      address: detail.address,
      status,
    } as const;

    setSaving(true);
    updateAdminUser(detail.id, payload)
      .then((updated) => {
        onSaved(updated);
        onSuccess(
          `Đã chuyển tài khoản ${updated.fullName} sang trạng thái "${
            statusOptions.find((option) => option.value === status)?.label
          }".`,
        );
        onClose();
      })
      .catch((requestError) => {
        onError(
          describeApiError(
            requestError,
            "Không đổi được trạng thái tài khoản. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => setSaving(false));
  };

  const handlePrimaryAction = () => {
    if (isBlocking && !confirming) {
      setConfirming(true);
      return;
    }
    applyChange();
  };

  return (
    <SupportModal
      title="Đổi trạng thái tài khoản"
      subtitle={user.fullName}
      onClose={onClose}
      width="max-w-lg"
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={confirming ? () => setConfirming(false) : onClose}
            disabled={saving}
          >
            {confirming ? "Quay lại" : "Hủy"}
          </Button>
          <Button
            size="sm"
            onClick={handlePrimaryAction}
            disabled={loading || Boolean(loadError) || unchanged || saving}
            className={`text-xs ${
              isBlocking
                ? "bg-amber-600 hover:bg-amber-700"
                : "bg-sky-600 hover:bg-sky-700"
            }`}
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            {confirming
              ? "Xác nhận thay đổi"
              : isBlocking
                ? "Tiếp tục"
                : "Áp dụng"}
          </Button>
        </>
      }
    >
      {loading && <SupportStateBlock state="loading" compact />}

      {!loading && loadError && (
        <SupportStateBlock
          state="error"
          description={loadError}
          onRetry={() => setReloadToken((token) => token + 1)}
          compact
        />
      )}

      {!loading && !loadError && detail && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <span className="text-[11px] font-semibold text-slate-500">
              Trạng thái hiện tại:
            </span>
            <AccountStatusBadge status={detail.status} />
          </div>

          <fieldset className="space-y-2" disabled={confirming}>
            <legend className="mb-1 text-xs font-bold text-slate-700">
              Chọn trạng thái mới
            </legend>
            {statusOptions.map((option) => (
              <label
                key={option.value}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  status === option.value
                    ? "border-sky-300 bg-sky-50"
                    : "border-slate-200 hover:bg-slate-50"
                } ${confirming ? "opacity-60" : ""}`}
              >
                <input
                  type="radio"
                  name="support-account-status"
                  value={option.value}
                  checked={status === option.value}
                  onChange={() => setStatus(option.value)}
                  className="mt-0.5 h-3.5 w-3.5 accent-sky-600"
                />
                <span>
                  <span className="block text-xs font-bold text-slate-900">
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    {option.hint}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>

          {confirming && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="text-xs text-amber-900">
                <p className="font-bold">Vui lòng xác nhận lại thao tác</p>
                <p className="mt-1 leading-relaxed">
                  Tài khoản <strong>{detail.fullName}</strong> sẽ không thể đăng
                  nhập và mọi phiên đang hoạt động sẽ bị kết thúc. Hãy đảm bảo
                  bạn đã ghi nhận lý do xử lý theo quy trình hỗ trợ.
                </p>
              </div>
            </div>
          )}

          {unchanged && !confirming && (
            <p className="text-[11px] text-slate-400">
              Hãy chọn một trạng thái khác với trạng thái hiện tại để tiếp tục.
            </p>
          )}
        </div>
      )}
    </SupportModal>
  );
}
