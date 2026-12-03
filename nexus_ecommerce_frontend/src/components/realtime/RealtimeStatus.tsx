import { Wifi, WifiOff } from "lucide-react";
import type { RealtimeStatus as RealtimeConnectionStatus } from "../../types/realtimeType";

type RealtimeStatusProps = {
  status: RealtimeConnectionStatus;
  actor: "BUYER" | "ADMIN";
};

const labels: Record<RealtimeConnectionStatus, string> = {
  idle: "Chưa kết nối",
  connecting: "Đang kết nối",
  connected: "Đã kết nối",
  reconnecting: "Đang kết nối lại",
  disconnected: "Kết nối đang tạm gián đoạn",
  error: "Không thể kết nối",
};

export function RealtimeStatus({ status, actor }: RealtimeStatusProps) {
  if (status === "idle" || status === "connected") return null;
  const isError = status === "error" || status === "disconnected";
  const subject = actor === "BUYER" ? "trạng thái" : "yêu cầu mới";
  const label = `${labels[status]} cập nhật ${subject}${
    status === "connecting" || status === "reconnecting" ? "..." : "."
  }`;

  return (
    <div
      className={`mb-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
        isError
          ? "border-danger/30 bg-danger/5 text-danger"
          : "border-warning-border bg-warning-surface text-warning-text"
      }`}
      role={isError ? "alert" : "status"}
    >
      {isError ? (
        <WifiOff className="h-4 w-4 shrink-0" />
      ) : (
        <Wifi className="h-4 w-4 shrink-0" />
      )}
      <span>{label}</span>
    </div>
  );
}
