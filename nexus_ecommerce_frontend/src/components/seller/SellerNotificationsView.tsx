import { useCallback, useState } from "react";
import {
  listNotifications as loadNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../../api/notificationApi";
import { useNotifications } from "../../hooks/useNotifications";
import { useToast } from "../ToastProvider";
import { errorText, formatSellerDate } from "../../utils/sellerCenterFormat";
import { SellerPageState } from "./SellerPageState";
export function SellerNotificationsView() {
  const [page, setPage] = useState(1);
  const { data, unreadCount, loading, error, refetch } = useNotifications(page);
  const { success, error: toastError } = useToast();
  const [mutating, setMutating] = useState(false);
  const reload = useCallback(async () => {
    refetch();
  }, [refetch]);
  const markOne = async (id: string) => {
    setMutating(true);
    try {
      await markNotificationRead(id);
      success("Đã đánh dấu thông báo đã đọc.");
      refetch();
    } catch (e) {
      toastError(errorText(e));
    } finally {
      setMutating(false);
    }
  };
  const markAll = async () => {
    setMutating(true);
    try {
      await markAllNotificationsRead();
      success("Đã đánh dấu tất cả thông báo đã đọc.");
      refetch();
    } catch (e) {
      toastError(errorText(e));
    } finally {
      setMutating(false);
    }
  };
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-end justify-between">
        <div>
          <p className="text-xs font-semibold uppercase text-emerald-700">
            Seller Center / Tài khoản
          </p>
          <h1 className="mt-1 text-2xl font-bold">Thông báo</h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-slate-600">
            Chưa đọc: {unreadCount ?? "—"}
          </span>
          <button
            disabled={mutating || unreadCount === 0}
            onClick={() => void markAll()}
            className="rounded-lg border bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50"
          >
            Đánh dấu tất cả đã đọc
          </button>
        </div>
      </header>
      <SellerPageState loading={loading} error={error} retry={reload}>
        {data && (
          <>
            <section className="divide-y rounded-xl border bg-white">
              {data.items.map((item) => (
                <article
                  key={item.id}
                  className={`flex flex-wrap items-start justify-between gap-4 p-4 ${item.readAt === null ? "bg-emerald-50/50" : ""}`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">
                        {item.title ?? item.type}
                      </h2>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px]">
                        {item.type}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px]">
                        {item.channel}
                      </span>
                      {item.readAt === null && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          Chưa đọc
                        </span>
                      )}
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                      {item.content}
                    </p>
                    <p className="mt-2 text-xs text-slate-400">
                      Tạo {formatSellerDate(item.createdAt)} · Gửi{" "}
                      {formatSellerDate(item.sentAt)}
                    </p>
                  </div>
                  {item.readAt === null && (
                    <button
                      disabled={mutating}
                      className="text-sm font-semibold text-emerald-700 disabled:opacity-50"
                      onClick={() => void markOne(item.id)}
                    >
                      Đánh dấu đã đọc
                    </button>
                  )}
                </article>
              ))}
              {data.items.length === 0 && (
                <p className="p-10 text-center text-sm text-slate-500">
                  {data.message === "No Data"
                    ? "Chưa có thông báo."
                    : "Không có thông báo."}
                </p>
              )}
            </section>
            <div className="flex justify-end gap-3 text-sm">
              <span>
                Trang {data.pagination.page} / {data.pagination.totalPages} ·{" "}
                {data.pagination.total} thông báo
              </span>
              <button
                disabled={page <= 1}
                className="rounded border px-3 py-1 disabled:opacity-40"
                onClick={() => setPage((v) => v - 1)}
              >
                Trước
              </button>
              <button
                disabled={page >= data.pagination.totalPages}
                className="rounded border px-3 py-1 disabled:opacity-40"
                onClick={() => setPage((v) => v + 1)}
              >
                Sau
              </button>
            </div>
          </>
        )}
      </SellerPageState>
    </div>
  );
}
