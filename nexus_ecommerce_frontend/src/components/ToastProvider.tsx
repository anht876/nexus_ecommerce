import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Toast, type ToastData, type ToastVariant } from "./Toast";

type ToastContextValue = {
  show: (message: string, variant?: ToastVariant) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  dismiss: () => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastData | null>(null);

  const value = useMemo<ToastContextValue>(
    () => ({
      show: (message, variant = "info") =>
        setToast({ message, variant, id: Date.now() }),
      success: (message) =>
        setToast({ message, variant: "success", id: Date.now() }),
      error: (message) =>
        setToast({ message, variant: "error", id: Date.now() }),
      info: (message) => setToast({ message, variant: "info", id: Date.now() }),
      dismiss: () => setToast(null),
    }),
    [],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast && <Toast key={toast.id} {...toast} onClose={value.dismiss} />}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast phải được dùng bên trong ToastProvider.");
  }
  return context;
}
