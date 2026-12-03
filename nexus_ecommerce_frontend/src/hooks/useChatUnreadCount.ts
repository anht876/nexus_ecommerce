import { useCallback, useEffect, useState } from "react";
import { getChatUnreadCount } from "../api/chatApi";
import type { RealtimeEventFrame } from "../types/realtimeType";
import { useRealtime } from "./useRealtime";

export const CHAT_UNREAD_COUNT_REFRESH_EVENT = "chat:unread-count-refresh";

export function useChatUnreadCount(enabled: boolean): number {
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshUnreadCount = useCallback(() => {
    if (!enabled) {
      setUnreadCount(0);
      return;
    }

    getChatUnreadCount()
      .then(({ unreadCount: count }) => {
        setUnreadCount(Math.max(0, count));
      })
      .catch(() => undefined);
  }, [enabled]);

  useEffect(() => {
    refreshUnreadCount();
  }, [refreshUnreadCount]);

  useEffect(() => {
    if (!enabled) return;

    const refreshOnReturn = () => {
      if (document.visibilityState === "visible") refreshUnreadCount();
    };
    window.addEventListener("focus", refreshUnreadCount);
    document.addEventListener("visibilitychange", refreshOnReturn);
    window.addEventListener(
      CHAT_UNREAD_COUNT_REFRESH_EVENT,
      refreshUnreadCount,
    );

    return () => {
      window.removeEventListener("focus", refreshUnreadCount);
      document.removeEventListener("visibilitychange", refreshOnReturn);
      window.removeEventListener(
        CHAT_UNREAD_COUNT_REFRESH_EVENT,
        refreshUnreadCount,
      );
    };
  }, [enabled, refreshUnreadCount]);

  useRealtime({
    enabled,
    onEvent: (event: RealtimeEventFrame["event"]) => {
      if (
        event.type === "chat.message.created" ||
        event.type === "chat.message.read" ||
        event.type === "chat.message.deleted"
      ) {
        refreshUnreadCount();
      }
    },
  });

  return unreadCount;
}
