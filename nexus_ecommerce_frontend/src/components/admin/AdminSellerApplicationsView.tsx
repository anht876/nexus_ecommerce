import React from "react";
import type { SellerApplicationStatus } from "../../types/supportType";
import type {
  RealtimeEventFrame,
  RealtimeStatus,
} from "../../types/realtimeType";
import { SupportSellerApplicationsView } from "../support/sellers/SupportSellerApplicationsView";

type AdminSellerApplicationsViewProps = {
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onPendingCountRefresh: () => void;
  realtimeEnabled?: boolean;
  realtimeStatus?: RealtimeStatus;
  onNewRequest?: (event: RealtimeEventFrame["event"]) => void;
  initialStatus?: SellerApplicationStatus;
  initialPage?: number;
  initialLimit?: number;
};

export function AdminSellerApplicationsView({
  onSuccess,
  onError,
  onPendingCountRefresh,
  realtimeEnabled,
  realtimeStatus,
  onNewRequest,
  initialStatus,
  initialPage,
  initialLimit,
}: AdminSellerApplicationsViewProps) {
  return (
    <SupportSellerApplicationsView
      onSuccess={onSuccess}
      onError={onError}
      onPendingCountRefresh={onPendingCountRefresh}
      realtimeEnabled={realtimeEnabled}
      realtimeStatus={realtimeStatus}
      onNewRequest={onNewRequest}
      initialStatus={initialStatus}
      initialPage={initialPage}
      initialLimit={initialLimit}
      heading="Yêu cầu người bán"
      description="Xem xét các yêu cầu đăng ký trở thành người bán."
    />
  );
}
