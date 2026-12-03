import React, { useEffect, useState } from "react";
import {
  getActiveMode,
  getMySessions,
  revokeMySession,
  setActiveMode,
} from "../../api/accountApi";
import type { AccountMode, UserSession } from "../../types/authType";
import { ConfirmDialog } from "../ConfirmDialog";
import { Button } from "../ui/button";

type AccountSecurityPanelProps = {
  onNotice: (type: "success" | "error", text: string) => void;
  onCurrentSessionRevoked: () => void;
};

export function AccountSecurityPanel({
  onNotice,
  onCurrentSessionRevoked,
}: AccountSecurityPanelProps) {
  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [mode, setMode] = useState<AccountMode | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<UserSession | null>(null);
  const [revokeError, setRevokeError] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const [sessionResult, modeResult] = await Promise.all([
        getMySessions(),
        getActiveMode(),
      ]);
      setSessions(sessionResult.items);
      setMode(modeResult);
    } catch {
      onNotice(
        "error",
        "Không thể tải thông tin bảo mật. Vui lòng thử lại sau.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const changeMode = async (nextMode: "BUYER" | "SELLER") => {
    setBusyId(`mode:${nextMode}`);
    try {
      setMode(await setActiveMode(nextMode));
      onNotice("success", "Chế độ tài khoản đã được cập nhật.");
    } catch {
      onNotice("error", "Chế độ này chưa khả dụng cho tài khoản của bạn.");
    } finally {
      setBusyId(null);
    }
  };

  const revoke = () => {
    if (!revokeTarget) return;
    setBusyId(revokeTarget.id);
    setRevokeError("");
    revokeMySession(revokeTarget.id)
      .then((result) => {
        if (result.currentSession) {
          onCurrentSessionRevoked();
          return;
        }
        setSessions((current) =>
          current.map((item) =>
            item.id === revokeTarget.id
              ? {
                  ...item,
                  status: "REVOKED",
                  canRevoke: false,
                  revokedAt: new Date().toISOString(),
                }
              : item,
          ),
        );
        onNotice("success", "Thiết bị đã được đăng xuất.");
        setRevokeTarget(null);
      })
      .catch(() => {
        const message =
          "Không thể đăng xuất thiết bị này. Vui lòng thử lại sau.";
        setRevokeError(message);
        onNotice("error", message);
      })
      .finally(() => setBusyId(null));
  };

  if (loading)
    return (
      <div className="py-20 text-center text-xs text-muted">
        Đang tải bảo mật tài khoản...
      </div>
    );

  return (
    <div className="space-y-5">
      <div className="border-b border-border pb-4">
        <h2 className="text-lg font-extrabold text-heading">
          Bảo mật tài khoản
        </h2>
        <p className="text-xs text-muted mt-1">
          Kiểm tra các thiết bị đang đăng nhập và lựa chọn chế độ sử dụng.
        </p>
      </div>
      {mode && (
        <div className="rounded-xl border border-info-border bg-info-surface p-4">
          <h3 className="text-sm font-extrabold text-heading">
            Chế độ tài khoản
          </h3>
          <p className="mt-1 text-xs text-muted">
            Chế độ hiện tại:{" "}
            <strong className="text-primary">
              {mode.activeMode === "SELLER" ? "Người bán" : "Người mua"}
            </strong>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {mode.availableModes.map((item) => (
              <Button
                key={item}
                type="button"
                variant={item === mode.activeMode ? "default" : "outline"}
                disabled={item === mode.activeMode || busyId === `mode:${item}`}
                onClick={() => void changeMode(item)}
                className="h-auto px-3 py-1.5 text-xs"
              >
                {item === "SELLER" ? "Người bán" : "Người mua"}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="rounded-xl border border-border p-4">
        <h3 className="text-sm font-extrabold text-heading">
          Thiết bị đăng nhập
        </h3>
        <p className="mt-1 text-xs text-muted">
          Đăng xuất những thiết bị bạn không còn sử dụng.
        </p>
        <div className="mt-4 space-y-3">
          {sessions.length === 0 && (
            <p className="text-xs text-muted">Chưa có thông tin thiết bị.</p>
          )}
          {sessions.map((session) => (
            <div
              key={session.id}
              className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 first:border-t-0 first:pt-0"
            >
              <div>
                <p className="text-xs font-bold text-heading">
                  {session.deviceInfo || "Thiết bị không xác định"}{" "}
                  {session.isCurrent && (
                    <span className="font-normal text-primary">
                      (Thiết bị hiện tại)
                    </span>
                  )}
                </p>
                <p className="mt-1 text-[11px] text-muted">
                  {session.ipAddress || "Không rõ vị trí"} ·{" "}
                  {new Date(session.createdAt).toLocaleDateString("vi-VN")}
                </p>
              </div>
              {session.canRevoke && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyId === session.id}
                  onClick={() => setRevokeTarget(session)}
                  className="h-auto px-3 py-1.5 text-[11px] text-danger"
                >
                  Đăng xuất
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>
      <ConfirmDialog
        open={revokeTarget !== null}
        title="Đăng xuất thiết bị?"
        description={
          revokeTarget
            ? `Bạn có chắc muốn đăng xuất ${revokeTarget.deviceInfo || "thiết bị này"} không?`
            : ""
        }
        confirmLabel="Đăng xuất"
        busy={busyId === revokeTarget?.id}
        errorMessage={revokeError}
        onConfirm={revoke}
        onCancel={() => {
          setRevokeTarget(null);
          setRevokeError("");
        }}
      />
    </div>
  );
}
