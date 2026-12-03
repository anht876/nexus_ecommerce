import { createContext, useContext } from "react";

export const ChatUnreadCountContext = createContext<number | null>(null);

export function useGlobalChatUnreadCount(): number | null {
  return useContext(ChatUnreadCountContext);
}
