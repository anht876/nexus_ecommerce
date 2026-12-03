import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Check,
  CheckCheck,
  CircleCheck,
  CircleX,
  ClipboardList,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "../ui/button";
import type { SellerUpgradeNotification } from "../../types/realtimeType";

type SellerUpgradeNotificationCenterProps = {
  notifications: SellerUpgradeNotification[];
  onMarkRead: (notificationId: string) => void;
  onMarkAllRead: () => void;
  onRemove: (notificationId: string) => void;
  onSelect: (notification: SellerUpgradeNotification) => void;
  emptyMessage?: string;
  appearance?: "light" | "admin";
  onOpen?: () => void;
};

function formatNotificationTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function SellerUpgradeNotificationCenter({
  notifications,
  onMarkRead,
  onMarkAllRead,
  onRemove,
  onSelect,
  emptyMessage = "Thông tin xét duyệt gian hàng sẽ xuất hiện tại đây.",
  appearance = "light",
  onOpen,
}: SellerUpgradeNotificationCenterProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const unreadCount = notifications.filter((item) => !item.read).length;

  useEffect(() => {
    if (!open) return;

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, [open]);

  const handleSelect = (notification: SellerUpgradeNotification) => {
    onSelect(notification);
    setOpen(false);
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          onOpen?.();
        }}
        className={`relative rounded-lg border p-2 transition-colors ${
          appearance === "admin"
            ? "border-slate-700 bg-slate-800 text-slate-300 shadow-sm hover:border-slate-500 hover:bg-slate-700 hover:text-white"
            : "border-transparent text-text-secondary hover:bg-slate-100 hover:text-heading"
        }`}
        title="Thông báo"
        aria-label={`Thông báo${unreadCount ? `, ${unreadCount} chưa đọc` : ""}`}
        aria-expanded={open}
        aria-controls="seller-upgrade-notification-center"
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section
          id="seller-upgrade-notification-center"
          className="absolute right-0 top-12 z-[60] w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-border bg-white shadow-2xl"
          aria-label="Trung tâm thông báo"
        >
          <div className="flex items-start justify-between border-b border-border px-4 py-3">
            <div>
              <h2 className="text-base font-bold text-heading">Thông báo</h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                {unreadCount > 0
                  ? `${unreadCount} thông báo chưa đọc`
                  : "Bạn đã đọc hết thông báo"}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-xs text-primary"
                  onClick={onMarkAllRead}
                >
                  <CheckCheck className="mr-1 h-3.5 w-3.5" />
                  Đọc tất cả
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Đóng thông báo"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="max-h-[60vh] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Bell className="mx-auto h-9 w-9 text-subtle" />
                <p className="mt-3 text-sm font-semibold text-heading">
                  Chưa có thông báo
                </p>
                <p className="mt-1 text-xs text-text-secondary">
                  {emptyMessage}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {notifications.map((notification) => {
                  const approved = notification.status === "APPROVED";
                  const requested = notification.status === "REQUESTED";
                  const title = requested
                    ? "Có yêu cầu đăng ký người bán mới"
                    : approved
                      ? "Yêu cầu mở gian hàng đã được chấp thuận"
                      : "Yêu cầu mở gian hàng đã bị từ chối";
                  const description = requested
                    ? "Một hồ sơ mới đang chờ được xét duyệt."
                    : approved
                      ? "Bạn đã được cấp quyền bán hàng trên Nexus."
                      : notification.reason ||
                        "Vui lòng xem lại thông tin và gửi lại yêu cầu.";
                  return (
                    <div
                      key={notification.id}
                      className={`group flex gap-3 px-4 py-3 transition-colors hover:bg-surface ${
                        notification.read ? "bg-white" : "bg-primary/5"
                      }`}
                    >
                      <div
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                          requested
                            ? "bg-primary/10 text-primary"
                            : approved
                              ? "bg-success/10 text-success"
                              : "bg-danger/10 text-danger"
                        }`}
                      >
                        {requested ? (
                          <ClipboardList className="h-4 w-4" />
                        ) : approved ? (
                          <CircleCheck className="h-4 w-4" />
                        ) : (
                          <CircleX className="h-4 w-4" />
                        )}
                      </div>
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => handleSelect(notification)}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-heading">
                            {title}
                          </p>
                          {!notification.read && (
                            <span
                              className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary"
                              aria-label="Chưa đọc"
                            />
                          )}
                        </div>
                        <p className="mt-1 text-xs leading-5 text-text-secondary">
                          {description}
                        </p>
                        <span className="mt-2 block text-[11px] text-subtle">
                          {formatNotificationTime(notification.occurredAt)}
                        </span>
                      </button>
                      <div className="flex shrink-0 flex-col items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                        <button
                          type="button"
                          className="rounded p-1 text-subtle hover:bg-slate-100 hover:text-heading"
                          aria-label={
                            notification.read ? "Đã đọc" : "Đánh dấu đã đọc"
                          }
                          onClick={() => onMarkRead(notification.id)}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="rounded p-1 text-subtle hover:bg-red-50 hover:text-danger"
                          aria-label="Xóa thông báo"
                          onClick={() => onRemove(notification.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="border-t border-border px-4 py-2.5 text-center text-xs text-text-secondary">
            {notifications.length} thông báo
          </div>
        </section>
      )}
    </div>
  );
}
