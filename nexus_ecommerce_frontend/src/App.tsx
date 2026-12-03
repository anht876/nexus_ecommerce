import React, { useCallback, useEffect, useState } from "react";
import { AppRouter } from "./components/AppRouter";
import { useToast } from "./components/ToastProvider";
import type { ToastVariant } from "./components/Toast";
import { useAppNavigation } from "./hooks/useAppNavigation";
import { useAppSession } from "./hooks/useAppSession";
import { useSellerUpgradeRealtime } from "./hooks/useSellerUpgradeRealtime";
import { useChatUnreadCount } from "./hooks/useChatUnreadCount";
import { SellerUpgradeRealtimeProvider } from "./components/realtime/SellerUpgradeRealtimeContext";
import {
  SELLER_UPGRADE_STATUS_EVENT,
  useSellerUpgradePolling,
} from "./hooks/useSellerUpgradePolling";
import type {
  RealtimeEventFrame,
  SellerUpgradeNotification,
} from "./types/realtimeType";

export default function App() {
  const { show: showGlobalToast } = useToast();
  const [notifications, setNotifications] = useState<
    SellerUpgradeNotification[]
  >([]);
  const showToast = (message: string, variant: ToastVariant = "info") => {
    showGlobalToast(message, variant);
  };
  const navigation = useAppNavigation({ onShowToast: showToast });
  const session = useAppSession({
    navigation: navigation.navigationRef,
    onShowToast: showToast,
  });

  const addSellerDecisionNotification = useCallback(
    (decision: {
      requestId?: string;
      eventId?: string;
      status: "APPROVED" | "REJECTED";
      reason: string | null;
      occurredAt?: string;
    }) => {
      setNotifications((current) => {
        const alreadyExists = current.some((item) =>
          decision.eventId
            ? item.id === decision.eventId
            : item.requestId === decision.requestId &&
              item.status === decision.status,
        );
        if (alreadyExists) return current;

        const id =
          decision.eventId ||
          `${decision.requestId || "seller-upgrade"}:${decision.status}`;
        const next: SellerUpgradeNotification = {
          id,
          requestId: decision.requestId,
          status: decision.status,
          reason: decision.reason,
          occurredAt: decision.occurredAt || new Date().toISOString(),
          read: false,
        };
        return [next, ...current];
      });
    },
    [],
  );

  const handleBuyerRealtimeEvent = useCallback(
    (event: RealtimeEventFrame["event"]) => {
      if (
        event.type !== "identity.seller-upgrade.approved" &&
        event.type !== "identity.seller-upgrade.rejected"
      ) {
        return;
      }
      const data = event.data as {
        requestId?: string;
        status?: "APPROVED" | "REJECTED";
        reason?: string | null;
      };
      if (data.status !== "APPROVED" && data.status !== "REJECTED") return;

      addSellerDecisionNotification({
        requestId: data.requestId,
        eventId: event.eventId,
        status: data.status,
        reason: data.reason ?? null,
        occurredAt: event.occurredAt,
      });
      window.dispatchEvent(new Event(SELLER_UPGRADE_STATUS_EVENT));
    },
    [addSellerDecisionNotification],
  );

  const handlePollingDecision = useCallback(
    (decision: {
      requestId: string;
      status: "APPROVED" | "REJECTED";
      reason: string | null;
    }) => {
      addSellerDecisionNotification(decision);
      window.dispatchEvent(new Event(SELLER_UPGRADE_STATUS_EVENT));
    },
    [addSellerDecisionNotification],
  );

  const canUseChat =
    session.currentUser?.roles?.some((role) =>
      ["BUYER", "SELLER"].includes(role),
    ) === true;
  const chatUnreadCount = useChatUnreadCount(session.isLoggedIn && canUseChat);

  const buyerRealtimeStatus = useSellerUpgradeRealtime({
    enabled:
      session.isLoggedIn &&
      session.currentUser?.roles?.includes("BUYER") === true,
    actor: "BUYER",
    onEvent: handleBuyerRealtimeEvent,
  });

  useSellerUpgradePolling({
    enabled:
      session.isLoggedIn &&
      navigation.currentView !== "seller-products" &&
      session.currentUser?.roles?.includes("BUYER") === true &&
      session.currentUser?.roles?.includes("SELLER") !== true &&
      buyerRealtimeStatus !== "connected" &&
      buyerRealtimeStatus !== "connecting" &&
      buyerRealtimeStatus !== "reconnecting",
    userId: session.currentUser?.id,
    onDecision: handlePollingDecision,
  });

  useEffect(() => {
    if (!session.isLoggedIn || !session.currentUser) {
      setNotifications([]);
    }
  }, [session.currentUser, session.isLoggedIn]);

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
      navigation.navigateTo("profile", "seller-registration");
    },
    [handleMarkNotificationRead, navigation.navigateTo],
  );

  return (
    <SellerUpgradeRealtimeProvider status={buyerRealtimeStatus}>
      <AppRouter
        currentView={navigation.currentView}
        profileTab={navigation.profileTab}
        isLoggedIn={session.isLoggedIn}
        currentUser={session.currentUser}
        selectedProductId={navigation.selectedProductId}
        directBuy={navigation.directBuy}
        selectedOrderId={navigation.selectedOrderId}
        selectedChatConversationId={navigation.selectedChatConversationId}
        selectedAuctionId={navigation.selectedAuctionId}
        selectedSellerName={navigation.selectedSellerName}
        productSearchQuery={navigation.productSearchQuery}
        emailForReset={session.emailForReset}
        developmentResetToken={session.developmentResetToken}
        passwordReset={session.passwordReset}
        successInfo={session.successInfo}
        navigateTo={navigation.navigateTo}
        onLoginSuccess={session.handleLoginSuccess}
        onRegisterSuccess={session.handleRegisterSuccess}
        onSetEmailForReset={session.setEmailForReset}
        onSetDevelopmentResetToken={session.setDevelopmentResetToken}
        onVerified={(resetToken) =>
          session.setPasswordReset({
            email: session.emailForReset,
            resetToken,
          })
        }
        onResetSuccess={session.handleResetSuccess}
        onProfileUpdated={session.handleProfileUpdated}
        onLogout={session.handleLogout}
        onSearch={(query) => {
          navigation.navigateTo("products");
          navigation.setProductSearchQuery(query);
        }}
        onShowToast={showToast}
        chatUnreadCount={chatUnreadCount}
        notifications={notifications}
        onMarkNotificationRead={handleMarkNotificationRead}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        onRemoveNotification={handleRemoveNotification}
        onSelectNotification={handleSelectNotification}
      />
    </SellerUpgradeRealtimeProvider>
  );
}
