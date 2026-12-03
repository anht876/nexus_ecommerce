import React, { useEffect, useState } from "react";
import type { AuthView } from "../types/appType";
import type { StoredUser, UserProfile } from "../types/authType";
import type { SupportNavKey } from "../types/supportType";
import { SupportLayout } from "../components/support/SupportLayout";
import { SupportHealthView } from "../components/support/SupportHealthView";
import { SupportOrdersView } from "../components/support/SupportOrdersView";
import { SupportShippingView } from "../components/support/SupportShippingView";
import { SupportEventLogsView } from "../components/support/SupportEventLogsView";
import { hasPrivilege } from "../utils/tokenUtils";
import { SupportUsersView } from "../components/support/users/SupportUsersView";
import { SupportReputationView } from "../components/support/reputation/SupportReputationView";
import { SupportSellerApplicationsView } from "../components/support/sellers/SupportSellerApplicationsView";
import { SupportProfileView } from "../components/support/profile/SupportProfileView";
import { useSupportNotice } from "../hooks/useSupportNotice";
import { readRoute, replaceSupportUserParam } from "../utils/routeUtils";

type SupportViewProps = {
  view: SupportNavKey;
  user: StoredUser | null;
  onNavigate: (view: AuthView, tab?: undefined, itemId?: string) => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onLogout: () => void;
};

export function SupportView({
  view,
  user,
  onNavigate,
  onProfileUpdated,
  onLogout,
}: SupportViewProps) {
  const { notifySuccess, notifyError } = useSupportNotice();
  const [inspectedUserId, setInspectedUserId] = useState<string | null>(
    () => readRoute().userId || null,
  );

  useEffect(() => {
    replaceSupportUserParam(inspectedUserId);
  }, [inspectedUserId]);

  const inspectReputation = (userId: string) => {
    setInspectedUserId(userId);
    onNavigate("support-reputation", undefined, userId);
  };

  return (
    <SupportLayout
      currentKey={view}
      user={user}
      onSelect={(key) => onNavigate(key)}
      onLogout={onLogout}
    >
      {view === "support-users" && (
        <SupportUsersView
          onInspectReputation={inspectReputation}
          onSuccess={notifySuccess}
          onError={notifyError}
        />
      )}

      {view === "support-reputation" && (
        <SupportReputationView
          userId={inspectedUserId}
          onSelectUser={setInspectedUserId}
        />
      )}

      {view === "support-sellers" && (
        <SupportSellerApplicationsView
          onSuccess={notifySuccess}
          onError={notifyError}
          realtimeEnabled={Boolean(user)}
        />
      )}

      {view === "support-profile" && (
        <SupportProfileView
          onProfileUpdated={onProfileUpdated}
          onSuccess={notifySuccess}
          onError={notifyError}
        />
      )}

      {view === "support-orders" && (
        <SupportOrdersView onSuccess={notifySuccess} onError={notifyError} />
      )}

      {view === "support-shipping" && (
        <SupportShippingView
          canCreate={hasPrivilege("SHIPPING.CREATE_SHIPMENT")}
          canUpdate={hasPrivilege("SHIPPING.UPDATE_STATUS")}
          onSuccess={notifySuccess}
          onError={notifyError}
        />
      )}

      {view === "support-event-logs" && (
        <SupportEventLogsView
          canViewDetail={hasPrivilege("EVENT_LOG.VIEW_DETAIL")}
        />
      )}

      {view === "support-health" && <SupportHealthView />}
    </SupportLayout>
  );
}
