export type RealtimeStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "error";

export type RealtimeReadyFrame = {
  type: "ready";
  data: {
    userId: string;
    roles: string[];
    sessionId: string;
  };
};

export type RealtimeEventType =
  | "identity.seller-upgrade.requested"
  | "identity.seller-upgrade.cancelled"
  | "identity.seller-upgrade.approved"
  | "identity.seller-upgrade.rejected";

export type SellerUpgradeRealtimeData = {
  requestId: string;
  applicantUserId: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  shopName?: string;
  reason?: string | null;
};

export type SellerUpgradeNotification = {
  id: string;
  requestId?: string;
  status: "REQUESTED" | "APPROVED" | "REJECTED";
  reason: string | null;
  occurredAt: string;
  read: boolean;
};

export type RealtimeEventFrame = {
  type: "event";
  event: {
    eventId: string;
    type: RealtimeEventType | string;
    source: string;
    occurredAt: string;
    data: Record<string, unknown>;
  };
};

export type RealtimeErrorFrame = {
  type: "error";
  code: string;
  message: string;
};

export type RealtimeFrame =
  | RealtimeReadyFrame
  | RealtimeEventFrame
  | RealtimeErrorFrame
  | { type: "pong"; timestamp?: string };
