import React, { useCallback, useEffect, useState } from "react";
import { CircleCheck } from "lucide-react";
import {
  cancelSellerUpgradeRequest,
  createSellerUpgradeRequest,
  getSellerUpgradeRequests,
} from "../../api/accountApi";
import type { SellerUpgradeRequest } from "../../types/authType";
import { SELLER_UPGRADE_STATUS_STORAGE_PREFIX } from "../../hooks/useSellerUpgradePolling";
import { getStoredUser, setSellerAccess } from "../../store/authStorage";
import { useSellerUpgradeRealtimeStatus } from "../realtime/SellerUpgradeRealtimeContext";
import { RealtimeStatus } from "../realtime/RealtimeStatus";
import { SELLER_UPGRADE_STATUS_EVENT } from "../../hooks/useSellerUpgradePolling";
import { ConfirmDialog } from "../ConfirmDialog";
import { Button } from "../ui/button";

type SellerUpgradePanelProps = {
  onNotice: (type: "success" | "error", text: string) => void;
  onSellerAccessChange?: (approved: boolean) => void;
};

const statusLabels: Record<SellerUpgradeRequest["status"], string> = {
  PENDING: "Đang chờ duyệt",
  APPROVED: "Đã được duyệt",
  REJECTED: "Đã từ chối",
  CANCELLED: "Đã huỷ",
};

export function SellerUpgradePanel({
  onNotice,
  onSellerAccessChange,
}: SellerUpgradePanelProps) {
  const [requests, setRequests] = useState<SellerUpgradeRequest[]>([]);
  const [shopName, setShopName] = useState("");
  const [shopDescription, setShopDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<SellerUpgradeRequest | null>(
    null,
  );
  const [cancelError, setCancelError] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    getSellerUpgradeRequests()
      .then((result) => {
        setRequests(result.items);
        const approved = result.items.some(
          (request) => request.status === "APPROVED",
        );
        setSellerAccess(approved);
        onSellerAccessChange?.(approved);
        const userId = getStoredUser()?.id;
        if (userId) {
          result.items.forEach((request) => {
            try {
              localStorage.setItem(
                `${SELLER_UPGRADE_STATUS_STORAGE_PREFIX}${userId}:${request.id}`,
                request.status,
              );
            } catch {
              // Continue when browser storage is unavailable.
            }
          });
        }
      })
      .catch(() => {
        onNotice(
          "error",
          "Không thể tải yêu cầu mở gian hàng. Vui lòng thử lại sau.",
        );
      })
      .finally(() => setLoading(false));
  }, [onNotice, onSellerAccessChange]);

  const realtimeStatus = useSellerUpgradeRealtimeStatus();

  useEffect(() => {
    const refreshFromRealtime = () => void load();
    window.addEventListener(SELLER_UPGRADE_STATUS_EVENT, refreshFromRealtime);
    return () =>
      window.removeEventListener(
        SELLER_UPGRADE_STATUS_EVENT,
        refreshFromRealtime,
      );
  }, [load]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (shopName.trim().length < 2) {
      onNotice("error", "Tên gian hàng cần có ít nhất 2 ký tự.");
      return;
    }

    const payload = {
      shopName: shopName.trim(),
      shopDescription: shopDescription.trim() || undefined,
    };
    setSaving(true);
    createSellerUpgradeRequest(payload.shopName, payload.shopDescription)
      .then((created) => {
        setRequests((current) => [created, ...current]);
        const approved = created.status === "APPROVED";
        setSellerAccess(approved);
        onSellerAccessChange?.(approved);
        const userId = getStoredUser()?.id;
        if (userId) {
          try {
            localStorage.setItem(
              `${SELLER_UPGRADE_STATUS_STORAGE_PREFIX}${userId}:${created.id}`,
              created.status,
            );
          } catch {
            // Continue when browser storage is unavailable.
          }
        }
        setShopName("");
        setShopDescription("");
        onNotice("success", "Yêu cầu mở gian hàng đã được gửi.");
      })
      .catch(() => {
        onNotice(
          "error",
          "Không thể gửi yêu cầu. Vui lòng kiểm tra lại thông tin.",
        );
      })
      .finally(() => setSaving(false));
  };

  const cancel = () => {
    if (!cancelTarget) return;
    setSaving(true);
    setCancelError("");
    cancelSellerUpgradeRequest(cancelTarget.id)
      .then((updated) => {
        setRequests((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
        const approved =
          updated.status === "APPROVED" ||
          requests.some(
            (request) =>
              request.id !== updated.id && request.status === "APPROVED",
          );
        setSellerAccess(approved);
        onSellerAccessChange?.(approved);
        setCancelTarget(null);
        onNotice("success", "Yêu cầu đã được huỷ.");
      })
      .catch(() => {
        const message = "Không thể huỷ yêu cầu này.";
        setCancelError(message);
        onNotice("error", message);
      })
      .finally(() => setSaving(false));
  };

  if (loading)
    return (
      <div className="py-20 text-center text-xs text-muted">
        Đang tải yêu cầu mở gian hàng...
      </div>
    );

  return (
    <div className="space-y-5">
      <RealtimeStatus status={realtimeStatus} actor="BUYER" />
      {requests.some((request) => request.status === "APPROVED") && (
        <div className="flex items-center gap-3 rounded-xl border border-success bg-success/10 p-4 shadow-sm">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success text-white">
            <CircleCheck className="h-5 w-5" />
          </div>
          <p className="text-sm font-bold text-success">Bạn đã được duyệt</p>
        </div>
      )}
      <div className="border-b border-border pb-4">
        <h2 className="text-lg font-extrabold text-heading">
          Đăng ký người bán
        </h2>
        <p className="text-xs text-muted mt-1">
          Gửi thông tin gian hàng để Admin xét duyệt quyền bán hàng trên Nexus.
        </p>
      </div>
      {!requests.some((request) => request.status === "APPROVED") && (
        <form
          onSubmit={submit}
          className="rounded-xl border border-border bg-surface p-4 space-y-3"
        >
          <label className="space-y-1 block">
            <span className="text-[11px] font-semibold text-slate-dark">
              Tên gian hàng
            </span>
            <input
              value={shopName}
              onChange={(event) => setShopName(event.target.value)}
              maxLength={120}
              className="w-full rounded-lg border border-border-strong bg-white px-3 py-2 text-xs text-heading outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-[11px] font-semibold text-slate-dark">
              Giới thiệu gian hàng
            </span>
            <textarea
              value={shopDescription}
              onChange={(event) => setShopDescription(event.target.value)}
              maxLength={2000}
              rows={3}
              className="w-full rounded-lg border border-border-strong bg-white px-3 py-2 text-xs text-heading outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </label>
          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={saving}
              className="h-auto px-4 py-2 text-xs"
            >
              {saving ? "Đang gửi..." : "Gửi yêu cầu"}
            </Button>
          </div>
        </form>
      )}
      <div className="rounded-xl border border-border p-4">
        <h3 className="text-sm font-extrabold text-heading">Lịch sử yêu cầu</h3>
        <div className="mt-4 space-y-3">
          {requests.length === 0 && (
            <p className="text-xs text-muted">Bạn chưa gửi yêu cầu nào.</p>
          )}
          {requests.map((request) => (
            <div
              key={request.id}
              className="border-t border-border pt-3 first:border-t-0 first:pt-0"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-heading">
                    {request.shopName}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    {statusLabels[request.status]} ·{" "}
                    {new Date(request.submittedAt).toLocaleDateString("vi-VN")}
                  </p>
                  {request.decisionReason && (
                    <p className="mt-1 text-[11px] text-muted">
                      {request.decisionReason}
                    </p>
                  )}
                </div>
                {request.status === "PENDING" && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCancelTarget(request)}
                    className="h-auto px-3 py-1.5 text-[11px] text-danger"
                  >
                    Huỷ
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      <ConfirmDialog
        open={cancelTarget !== null}
        title="Huỷ yêu cầu mở gian hàng?"
        description={
          cancelTarget
            ? `Bạn có chắc muốn huỷ yêu cầu cho ${cancelTarget.shopName} không?`
            : ""
        }
        confirmLabel="Huỷ yêu cầu"
        busy={saving}
        errorMessage={cancelError}
        onConfirm={cancel}
        onCancel={() => {
          setCancelTarget(null);
          setCancelError("");
        }}
      />
    </div>
  );
}
