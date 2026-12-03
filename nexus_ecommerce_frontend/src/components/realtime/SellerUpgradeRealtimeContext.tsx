import { createContext, useContext, type ReactNode } from "react";
import type { RealtimeStatus } from "../../types/realtimeType";

type ProviderProps = { status: RealtimeStatus; children: ReactNode };
const Context = createContext<RealtimeStatus>("idle");

export function SellerUpgradeRealtimeProvider({
  status,
  children,
}: ProviderProps) {
  return <Context.Provider value={status}>{children}</Context.Provider>;
}

export function useSellerUpgradeRealtimeStatus(): RealtimeStatus {
  return useContext(Context);
}
