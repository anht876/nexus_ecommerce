import { useCallback, useRef } from "react";
import { useRealtime } from "./useRealtime";
import type { RealtimeEventFrame, RealtimeStatus } from "../types/realtimeType";

type SellerUpgradeRealtimeOptions = {
  enabled: boolean;
  actor: "BUYER" | "ADMIN";
  onEvent?: (event: RealtimeEventFrame["event"]) => void;
};

const BUYER_EVENTS = new Set([
  "identity.seller-upgrade.approved",
  "identity.seller-upgrade.rejected",
]);
const ADMIN_EVENTS = new Set([
  "identity.seller-upgrade.requested",
  "identity.seller-upgrade.cancelled",
  "identity.seller-upgrade.approved",
  "identity.seller-upgrade.rejected",
]);

export function useSellerUpgradeRealtime({
  enabled,
  actor,
  onEvent,
}: SellerUpgradeRealtimeOptions): RealtimeStatus {
  const handledEvents = useRef(new Set<string>());
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const handleEvent = useCallback(
    (event: RealtimeEventFrame["event"]) => {
      const allowedEvents = actor === "BUYER" ? BUYER_EVENTS : ADMIN_EVENTS;
      if (!allowedEvents.has(event.type)) return;
      if (handledEvents.current.has(event.eventId)) return;
      handledEvents.current.add(event.eventId);
      if (handledEvents.current.size > 50) {
        const first = handledEvents.current.values().next().value;
        if (first) handledEvents.current.delete(first);
      }
      onEventRef.current?.(event);
    },
    [actor],
  );

  return useRealtime({ enabled, onEvent: handleEvent }).status;
}
