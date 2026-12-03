import React from "react";
import type { AuthView } from "../types/appType";
import type { StoredUser } from "../types/authType";
import { SellerLayout } from "../components/seller/SellerLayout";
const SellerProductsView = React.lazy(() =>
  import("./SellerProductsView").then(({ SellerProductsView }) => ({
    default: SellerProductsView,
  })),
);
const SellerAuctionsView = React.lazy(() =>
  import("./SellerAuctionsView").then(({ SellerAuctionsView }) => ({
    default: SellerAuctionsView,
  })),
);
const SellerOrdersView = React.lazy(() =>
  import("../components/seller/SellerOrdersView").then(
    ({ SellerOrdersView }) => ({ default: SellerOrdersView }),
  ),
);
const SellerInventoryView = React.lazy(() =>
  import("../components/seller/SellerInventoryView").then(
    ({ SellerInventoryView }) => ({ default: SellerInventoryView }),
  ),
);
const SellerDashboardView = React.lazy(() =>
  import("../components/seller/SellerDashboardView").then(
    ({ SellerDashboardView }) => ({ default: SellerDashboardView }),
  ),
);
const SellerReputationView = React.lazy(() =>
  import("../components/seller/SellerReputationView").then(
    ({ SellerReputationView }) => ({ default: SellerReputationView }),
  ),
);
const SellerNotificationsView = React.lazy(() =>
  import("../components/seller/SellerNotificationsView").then(
    ({ SellerNotificationsView }) => ({ default: SellerNotificationsView }),
  ),
);
const SellerNotificationPreferencesView = React.lazy(() =>
  import("../components/seller/SellerNotificationPreferencesView").then(
    ({ SellerNotificationPreferencesView }) => ({
      default: SellerNotificationPreferencesView,
    }),
  ),
);
type Props = {
  view: AuthView;
  user: StoredUser | null;
  onNavigate: (view: AuthView) => void;
  onLogout: () => void;
  initialSearch?: string;
  initialStatus?: "DRAFT" | "ACTIVE" | "INACTIVE" | "ARCHIVED";
  initialPage?: number;
  initialLimit?: number;
};
export function SellerView({
  view,
  user,
  onNavigate,
  onLogout,
  initialSearch,
  initialStatus,
  initialPage,
  initialLimit,
}: Props) {
  return (
    <SellerLayout
      currentPath={view}
      currentUser={user}
      onNavigate={onNavigate}
      onLogout={onLogout}
    >
      <React.Suspense
        fallback={
          <div
            role="status"
            className="min-h-96 rounded-xl bg-white p-8 text-center text-slate-500"
          >
            Đang mở Seller Center…
          </div>
        }
      >
        {view === "seller-products" ? (
          <SellerProductsView
            initialSearch={initialSearch}
            initialStatus={initialStatus}
            initialPage={initialPage}
            initialLimit={initialLimit}
          />
        ) : view === "seller-inventory" ? (
          <SellerInventoryView />
        ) : view === "seller-auctions" ? (
          user ? (
            <SellerAuctionsView sellerId={user.id} />
          ) : null
        ) : view === "seller-dashboard" ? (
          <SellerDashboardView />
        ) : view === "seller-orders" ? (
          user ? (
            <SellerOrdersView userId={user.id} />
          ) : null
        ) : view === "seller-reputation" ? (
          user ? (
            <SellerReputationView userId={user.id} />
          ) : null
        ) : view === "seller-notifications" ? (
          <SellerNotificationsView />
        ) : view === "seller-notification-preferences" ? (
          <SellerNotificationPreferencesView />
        ) : null}
      </React.Suspense>
    </SellerLayout>
  );
}
