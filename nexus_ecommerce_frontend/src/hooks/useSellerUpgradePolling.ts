import { useEffect, useRef } from "react";
import { getSellerUpgradeRequests } from "../api/accountApi";
import type { SellerUpgradeRequest } from "../types/authType";

type SellerDecision = Extract<
  SellerUpgradeRequest["status"],
  "APPROVED" | "REJECTED"
>;

type SellerUpgradePollingProps = {
  enabled: boolean;
  userId?: string;
  onDecision: (decision: {
    requestId: string;
    status: SellerDecision;
    reason: string | null;
  }) => void;
};

const POLLING_INTERVAL = 10_000;
export const SELLER_UPGRADE_STATUS_STORAGE_PREFIX =
  "nexus-seller-upgrade-status:";
export const SELLER_UPGRADE_STATUS_EVENT = "nexus:seller-upgrade-status";

export function useSellerUpgradePolling({
  enabled,
  userId,
  onDecision,
}: SellerUpgradePollingProps) {
  const previousStatuses = useRef(
    new Map<string, SellerUpgradeRequest["status"]>(),
  );
  const requestInFlight = useRef(false);

  useEffect(() => {
    if (!enabled) {
      previousStatuses.current.clear();
      return;
    }

    const checkStatus = () => {
      if (document.visibilityState !== "visible" || requestInFlight.current) {
        return;
      }

      requestInFlight.current = true;
      getSellerUpgradeRequests()
        .then((result) => {
          result.items.forEach((request) => {
            const previousStatus = previousStatuses.current.get(request.id);
            const storageKey = userId
              ? `${SELLER_UPGRADE_STATUS_STORAGE_PREFIX}${userId}:${request.id}`
              : null;
            let storedStatus: SellerUpgradeRequest["status"] | null = null;

            if (storageKey) {
              try {
                storedStatus = localStorage.getItem(storageKey) as
                  SellerUpgradeRequest["status"] | null;
              } catch {
                storedStatus = null;
              }
            }

            const wasPending =
              previousStatus === "PENDING" || storedStatus === "PENDING";
            if (
              wasPending &&
              (request.status === "APPROVED" ||
                request.status === "REJECTED") &&
              previousStatus !== request.status
            ) {
              onDecision({
                requestId: request.id,
                status: request.status,
                reason: request.decisionReason,
              });
              window.dispatchEvent(new Event(SELLER_UPGRADE_STATUS_EVENT));
            }

            previousStatuses.current.set(request.id, request.status);
            if (storageKey) {
              try {
                localStorage.setItem(storageKey, request.status);
              } catch {
                // Continue when browser storage is unavailable.
              }
            }
          });
        })
        .catch(() => undefined)
        .finally(() => {
          requestInFlight.current = false;
        });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkStatus();
      }
    };

    checkStatus();
    const intervalId = window.setInterval(checkStatus, POLLING_INTERVAL);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [enabled, onDecision]);
}
