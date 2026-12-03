import { useCallback, useEffect, useState } from "react";
import {
  getNotificationPreferences,
  updateNotificationPreferences,
} from "../../api/notificationApi";
import type {
  NotificationPreference,
  NotificationPreferences,
  UpdateNotificationPreferences,
} from "../../types/notificationType";
import { useToast } from "../ToastProvider";
import { SellerPageState } from "./SellerPageState";
import { errorText, getSellerError } from "../../utils/sellerCenterFormat";
const preferenceKey = (
  item: Pick<NotificationPreference, "type" | "channel">,
) => `${item.type}:${item.channel}`;
export function SellerNotificationPreferencesView() {
  const [data, setData] = useState<NotificationPreferences | null>(null);
  const [initial, setInitial] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const { success, error: toastError } = useToast();
  const retry = useCallback(() => setRefresh((v) => v + 1), []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getNotificationPreferences()
      .then((value) => {
        if (active) {
          setData(value);
          setInitial(value);
        }
      })
      .catch((reason) => {
        if (active) setError(reason);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh]);
  const changed = (data?.preferences ?? []).filter((item) => {
    const original = initial?.preferences.find(
      (saved) => preferenceKey(saved) === preferenceKey(item),
    );
    return original !== undefined && original.enabled !== item.enabled;
  });
  const save = async () => {
    if (!data || changed.length === 0) return;
    const payload: UpdateNotificationPreferences = {
      preferences: changed.map(({ type, channel, enabled }) => ({
        type,
        channel,
        enabled,
      })),
    };
    setSaving(true);
    try {
      await updateNotificationPreferences(payload);
      const saved = await getNotificationPreferences();
      setData(saved);
      setInitial(saved);
      success("Đã lưu tùy chọn thông báo.");
    } catch (reason) {
      const code = getSellerError(reason)?.code;
      if (code === "DUPLICATE_PREFERENCE_ITEM")
        toastError(
          "Danh sách cập nhật có mục trùng. Tải lại cài đặt rồi thử lại.",
        );
      else if (code === "MANDATORY_PREFERENCE_NOT_DISABLEABLE")
        toastError(
          "Không thể tắt thông báo bắt buộc về đơn hàng hoặc thanh toán.",
        );
      else toastError(errorText(reason));
    } finally {
      setSaving(false);
    }
  };
  const setEnabled = (target: NotificationPreference, enabled: boolean) =>
    setData((current) =>
      current
        ? {
            ...current,
            preferences: current.preferences.map((item) =>
              preferenceKey(item) === preferenceKey(target)
                ? { ...item, enabled }
                : item,
            ),
          }
        : current,
    );
  const grouped = new Map<string, NotificationPreference[]>();
  for (const item of data?.preferences ?? []) {
    grouped.set(item.type, [...(grouped.get(item.type) ?? []), item]);
  }
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase text-emerald-700">
          Seller Center / Tài khoản
        </p>
        <h1 className="mt-1 text-2xl font-bold">Cài đặt thông báo</h1>
        <p className="mt-1 text-sm text-slate-500">
          Chọn kênh cho từng loại thông báo. Mục bắt buộc luôn được khóa bật.
        </p>
      </header>
      <SellerPageState loading={loading} error={error} retry={retry}>
        {data && (
          <>
            <div className="overflow-x-auto rounded-xl border bg-white">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Loại thông báo</th>
                    <th className="px-4 py-3">Kênh</th>
                    <th className="px-4 py-3">Bật</th>
                    <th className="px-4 py-3">Quy định</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from(grouped.entries()).flatMap(([type, items]) =>
                    items.map((item) => (
                      <tr key={preferenceKey(item)} className="border-t">
                        <td className="px-4 py-3">{type}</td>
                        <td className="px-4 py-3">{item.channel}</td>
                        <td className="px-4 py-3">
                          <input
                            aria-label={`${type} ${item.channel}`}
                            type="checkbox"
                            checked={item.enabled}
                            disabled={item.mandatory || saving}
                            onChange={(e) => setEnabled(item, e.target.checked)}
                          />
                        </td>
                        <td className="px-4 py-3">
                          {item.mandatory ? (
                            <span className="text-amber-700">Bắt buộc</span>
                          ) : (
                            "Tùy chọn"
                          )}
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
            <section className="rounded-xl border bg-white p-4 text-sm">
              <p>Gửi EMAIL: {data.channels.EMAIL ? "Đang bật" : "Đang tắt"}</p>
              <p className="mt-1">
                Gửi PUSH: {data.channels.PUSH ? "Đang bật" : "Đang tắt"}
              </p>
              {data.transactionalMandatory && (
                <p className="mt-2 text-amber-800">
                  Thông báo giao dịch bắt buộc: {data.mandatoryTypes.join(", ")}
                </p>
              )}
            </section>
            <button
              disabled={saving || changed.length === 0}
              onClick={() => void save()}
              className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {saving ? "Đang lưu…" : `Lưu ${changed.length} thay đổi`}
            </button>
          </>
        )}
      </SellerPageState>
    </div>
  );
}
