import React from "react";
import type { StoredUser, UserProfile } from "../../types/authType";
import type { AuthView, ProfileTab } from "../../types/appType";
import { SupportView } from "../../pages/SupportView";
import type { SupportNavKey } from "../../types/supportType";
import { isSupportView, readRoute } from "../../utils/routeUtils";

const AdminView = React.lazy(() =>
  import("../../pages/AdminView").then(({ AdminView }) => ({
    default: AdminView,
  })),
);
const SellerView = React.lazy(() =>
  import("../../pages/SellerView").then(({ SellerView }) => ({
    default: SellerView,
  })),
);

type Navigate = (
  view: AuthView,
  tab?: ProfileTab,
  itemId?: string,
  sellerName?: string,
) => void;

type Props = {
  currentView: AuthView;
  currentUser: StoredUser | null;
  navigateTo: Navigate;
  onProfileUpdated: (profile: UserProfile) => void;
  onLogout: () => void;
};

export function AppRouteGroups({
  currentView,
  currentUser,
  navigateTo,
  onProfileUpdated,
  onLogout,
}: Props) {
  return (
    <>
      {currentView.startsWith("seller-") && (
        <React.Suspense fallback={<div className="min-h-screen bg-surface" />}>
          <SellerView
            view={currentView}
            user={currentUser}
            onNavigate={navigateTo}
            onLogout={onLogout}
            initialSearch={readRoute().sellerProductSearch}
            initialStatus={readRoute().sellerProductStatus}
            initialPage={readRoute().sellerProductPage}
            initialLimit={readRoute().sellerProductLimit}
          />
        </React.Suspense>
      )}
      {(currentView === "admin-dashboard" ||
        currentView === "admin-users" ||
        currentView === "admin-reputation" ||
        currentView === "admin-auctions" ||
        currentView === "admin-orders" ||
        currentView === "admin-inventory" ||
        currentView === "admin-seller-applications" ||
        currentView === "admin-roles" ||
        currentView === "admin-categories") && (
        <React.Suspense
          fallback={<div className="min-h-screen bg-slate-100" />}
        >
          <AdminView
            view={currentView}
            user={currentUser}
            onNavigate={navigateTo}
            onLogout={onLogout}
          />
        </React.Suspense>
      )}
      {isSupportView(currentView) && (
        <SupportView
          view={currentView as SupportNavKey}
          user={currentUser}
          onNavigate={navigateTo}
          onProfileUpdated={onProfileUpdated}
          onLogout={onLogout}
        />
      )}
    </>
  );
}
