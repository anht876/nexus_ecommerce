import type { AxiosResponse } from "axios";
import { commerceClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  NotificationPage,
  NotificationPreferences,
  UnreadNotificationCount,
  UpdateNotificationPreferences,
} from "../types/notificationType";
function unwrap<T>(response: AxiosResponse<ApiEnvelope<T> | T>): T {
  const body = response.data;
  if (typeof body === "object" && body !== null && "data" in body) {
    const envelope = body as ApiEnvelope<T>;
    if (envelope.data !== undefined) return envelope.data;
  }
  return body as T;
}
export async function listNotifications(
  page: number,
  limit = 10,
): Promise<NotificationPage> {
  return unwrap(
    await commerceClient.get<ApiEnvelope<NotificationPage> | NotificationPage>(
      "/notifications",
      { params: { page, limit } },
    ),
  );
}
export async function getUnreadNotificationCount(): Promise<UnreadNotificationCount> {
  return unwrap(
    await commerceClient.get<
      ApiEnvelope<UnreadNotificationCount> | UnreadNotificationCount
    >("/notifications/unread-count"),
  );
}
export async function markNotificationRead(id: string): Promise<void> {
  await commerceClient.post(`/notifications/${encodeURIComponent(id)}/read`);
}
export async function markAllNotificationsRead(): Promise<{ updated: number }> {
  return unwrap(
    await commerceClient.post<
      ApiEnvelope<{ updated: number }> | { updated: number }
    >("/notifications/read-all"),
  );
}
export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  return unwrap(
    await commerceClient.get<
      ApiEnvelope<NotificationPreferences> | NotificationPreferences
    >("/notification-preferences"),
  );
}
export async function updateNotificationPreferences(
  payload: UpdateNotificationPreferences,
): Promise<NotificationPreferences> {
  return unwrap(
    await commerceClient.put<
      ApiEnvelope<NotificationPreferences> | NotificationPreferences
    >("/notification-preferences", payload),
  );
}
