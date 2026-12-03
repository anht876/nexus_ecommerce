import { useCallback, useEffect, useState } from "react";
import {
  getUnreadNotificationCount,
  listNotifications,
} from "../api/notificationApi";
import type { NotificationPage } from "../types/notificationType";
export function useNotifications(page: number) {
  const [data, setData] = useState<NotificationPage | null>(null);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [refresh, setRefresh] = useState(0);
  const refetch = useCallback(() => setRefresh((x) => x + 1), []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([listNotifications(page), getUnreadNotificationCount()])
      .then(([items, count]) => {
        if (active) {
          setData(items);
          setUnreadCount(count.unreadCount);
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
  }, [page, refresh]);
  return { data, unreadCount, loading, error, refetch };
}
