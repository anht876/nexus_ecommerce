export type NotificationItem = {
  id: string;
  type: string;
  channel: "EMAIL" | "PUSH" | string;
  status: string;
  title: string | null;
  content: string;
  sentAt: string | null;
  readAt: string | null;
  createdAt: string;
};
export type NotificationPage = {
  items: NotificationItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  empty: boolean;
  message?: "No Data";
};
export type UnreadNotificationCount = { unreadCount: number };
export type NotificationPreferences = {
  userId: string;
  transactionalMandatory: boolean;
  mandatoryTypes: string[];
  channels: { EMAIL: boolean; PUSH: boolean };
  preferences: NotificationPreference[];
};
export type NotificationPreference = {
  type: string;
  channel: "EMAIL" | "PUSH";
  enabled: boolean;
  mandatory: boolean;
};
export type UpdateNotificationPreferences = {
  preferences: Array<
    Pick<NotificationPreference, "type" | "channel" | "enabled">
  >;
};
