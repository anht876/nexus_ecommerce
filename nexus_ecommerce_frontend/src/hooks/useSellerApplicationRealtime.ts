import { useCallback, useRef } from "react";
import { useSellerUpgradeRealtime } from "./useSellerUpgradeRealtime";
import type { RealtimeEventFrame } from "../types/realtimeType";

type SellerApplicationRealtimeOptions = {
  enabled?: boolean;
  onReload: (event: RealtimeEventFrame["event"]) => void;
  onNewRequest?: (event: RealtimeEventFrame["event"]) => void;
};

export function useSellerApplicationRealtime({
  enabled = true,
  onReload,
  onNewRequest,
}: SellerApplicationRealtimeOptions) {
  const onReloadRef = useRef(onReload);
  const onNewRequestRef = useRef(onNewRequest);
  onReloadRef.current = onReload;
  onNewRequestRef.current = onNewRequest;

  const handleEvent = useCallback((event: RealtimeEventFrame["event"]) => {
    if (!event.type.startsWith("identity.seller-upgrade.")) return;
    if (event.type === "identity.seller-upgrade.requested") {
      onNewRequestRef.current?.(event);
    }
    onReloadRef.current(event);
  }, []);

  return useSellerUpgradeRealtime({
    enabled,
    actor: "ADMIN",
    onEvent: handleEvent,
  });
}
