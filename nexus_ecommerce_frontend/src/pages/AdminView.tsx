import React, { useCallback, useEffect, useState } from "react";
import { listSellerApplications } from "../api/supportApi";
import type { AuthView } from "../types/appType";
import type { StoredUser } from "../types/authType";
import type { SellerApplicationStatus } from "../types/supportType";
import type {
  RealtimeEventFrame,
  RealtimeStatus,
  SellerUpgradeNotification,
} from "../types/realtimeType";
import { useSellerApplicationRealtime } from "../hooks/useSellerApplicationRealtime";
import { readRoute } from "../utils/routeUtils";
import { AdminLayout } from "../components/admin/AdminLayout";
import { useSupportNotice } from "../hooks/useSupportNotice";

const AdminDashboardView = React.lazy(() =>
  import("./AdminDashboardView").then(({ AdminDashboardView }) => ({
    default: AdminDashboardView,
  })),
);
const AdminReputationView = React.lazy(() =>
  import("./AdminReputationView").then(({ AdminReputationView }) => ({
    default: AdminReputationView,
  })),
);
const AdminAuctionsView = React.lazy(() =>
  import("./AdminAuctionsView").then(({ AdminAuctionsView }) => ({
    default: AdminAuctionsView,
  })),
);
const AdminOrdersView = React.lazy(() =>
  import("./AdminOrdersView").then(({ AdminOrdersView }) => ({
    default: AdminOrdersView,
  })),
);
const AdminInventoryView = React.lazy(() =>
  import("./AdminInventoryView").then(({ AdminInventoryView }) => ({
    default: AdminInventoryView,
  })),
);
const AdminRolesView = React.lazy(() =>
  import("../components/admin/AdminRolesView").then(({ AdminRolesView }) => ({
    default: AdminRolesView,
  })),
);
const AdminUsersView = React.lazy(() =>
  import("../components/admin/AdminUsersView").then(({ AdminUsersView }) => ({
    default: AdminUsersView,
  })),
);
const AdminSellerApplicationsView = React.lazy(() =>
  import("../components/admin/AdminSellerApplicationsView").then(
    ({ AdminSellerApplicationsView }) => ({
      default: AdminSellerApplicationsView,
    }),
  ),
);
const AdminCategoriesView = React.lazy(() =>
  import("./AdminCategoriesView").then(({ AdminCategoriesView }) => ({
    default: AdminCategoriesView,
  })),
);

type AdminViewProps = {
  view:
    | "admin-dashboard"
    | "admin-users"
    | "admin-reputation"
    | "admin-auctions"
    | "admin-orders"
    | "admin-inventory"
    | "admin-seller-applications"
    | "admin-roles"
    | "admin-categories";
  user: StoredUser | null;
  onNavigate: (view: AuthView, tab?: undefined, itemId?: string) => void;
  onLogout: () => void;
};

export function AdminView({
  view,
  user,
  onNavigate,
  onLogout,
}: AdminViewProps) {
  const [pendingSellerApplicationCount, setPendingSellerApplicationCount] =
    useState<number | null>(null);
  const [notifications, setNotifications] = useState<
    SellerUpgradeNotification[]
  >([]);
  const route = readRoute();
  const { notifySuccess, notifyError } = useSupportNotice();
  const realtimeEnabled = Boolean(user);

  const refreshPendingSellerApplicationCount = useCallback(() => {
    listSellerApplications("PENDING", 1, 1)
      .then((result) => {
        setPendingSellerApplicationCount(result.pagination?.total ?? 0);
      })
      .catch(() => setPendingSellerApplicationCount(null));
  }, []);

  useEffect(() => {
    refreshPendingSellerApplicationCount();
  }, [refreshPendingSellerApplicationCount]);

  const handleNewSellerRequest = useCallback(
    (event: RealtimeEventFrame["event"]) => {
      const data = event.data as { requestId?: string };
      setNotifications((current) => {
        const duplicate = current.some(
          (item) =>
            item.id === event.eventId ||
            (item.requestId && item.requestId === data.requestId),
        );
        if (duplicate) return current;
        return [
          {
            id: event.eventId,
            requestId: data.requestId,
            status: "REQUESTED",
            reason: null,
            occurredAt: event.occurredAt,
            read: false,
          },
          ...current,
        ];
      });
    },
    [],
  );

  const adminRealtimeStatus = useSellerApplicationRealtime({
    enabled: realtimeEnabled,
    onReload: refreshPendingSellerApplicationCount,
    onNewRequest: handleNewSellerRequest,
  });

  const handleMarkNotificationRead = useCallback((notificationId: string) => {
    setNotifications((current) =>
      current.map((item) =>
        item.id === notificationId ? { ...item, read: true } : item,
      ),
    );
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    setNotifications((current) =>
      current.map((item) => ({ ...item, read: true })),
    );
  }, []);

  const handleRemoveNotification = useCallback((notificationId: string) => {
    setNotifications((current) =>
      current.filter((item) => item.id !== notificationId),
    );
  }, []);

  const handleSelectNotification = useCallback(
    (notification: SellerUpgradeNotification) => {
      handleMarkNotificationRead(notification.id);
      onNavigate("admin-seller-applications");
    },
    [handleMarkNotificationRead, onNavigate],
  );

  return (
    <AdminLayout
      currentPath={view}
      activeTab={
        view === "admin-dashboard"
          ? "dashboard"
          : view === "admin-reputation"
            ? "reputation"
            : view === "admin-auctions"
              ? "auctions"
              : view === "admin-orders"
                ? "orders"
                : view === "admin-inventory"
                  ? "inventory"
                  : view === "admin-roles"
                    ? "roles"
                    : view === "admin-categories"
                      ? "categories"
                      : view === "admin-seller-applications"
                        ? "seller-applications"
                        : "users"
      }
      currentUser={user}
      pendingSellerApplicationCount={pendingSellerApplicationCount}
      notifications={notifications}
      onMarkNotificationRead={handleMarkNotificationRead}
      onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
      onRemoveNotification={handleRemoveNotification}
      onSelectNotification={handleSelectNotification}
      onNavigate={onNavigate}
      onLogout={onLogout}
    >
      <React.Suspense fallback={<div className="min-h-96" />}>
        {view === "admin-dashboard" ? (
          <AdminDashboardView />
        ) : view === "admin-reputation" ? (
          <AdminReputationView initialUserId={route.userId} />
        ) : view === "admin-auctions" ? (
          <AdminAuctionsView />
        ) : view === "admin-orders" ? (
          <AdminOrdersView />
        ) : view === "admin-inventory" ? (
          <AdminInventoryView />
        ) : view === "admin-roles" ? (
          <AdminRolesView />
        ) : view === "admin-categories" ? (
          <AdminCategoriesView />
        ) : view === "admin-seller-applications" ? (
          <AdminSellerApplicationsView
            onSuccess={notifySuccess}
            onError={notifyError}
            onPendingCountRefresh={refreshPendingSellerApplicationCount}
            realtimeEnabled={false}
            realtimeStatus={adminRealtimeStatus}
            onNewRequest={handleNewSellerRequest}
            initialStatus={
              route.sellerApplicationStatus as
                SellerApplicationStatus | undefined
            }
            initialPage={route.sellerApplicationPage}
            initialLimit={route.sellerApplicationLimit}
          />
        ) : (
          <AdminUsersView onNavigate={onNavigate} />
        )}
      </React.Suspense>
    </AdminLayout>
  );
}
