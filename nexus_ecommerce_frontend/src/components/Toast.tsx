import React, { useEffect } from "react";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastVariant = "success" | "error" | "info";

export interface ToastData {
  message: string;
  variant: ToastVariant;
  id: number;
}

type ToastProps = ToastData & {
  onClose: () => void;
};

export const Toast: React.FC<ToastProps> = ({ message, onClose, variant }) => {
  useEffect(() => {
    const timeout = window.setTimeout(onClose, 3500);
    return () => window.clearTimeout(timeout);
  }, [message, onClose]);

  const Icon =
    variant === "success" ? CheckCircle2 : variant === "error" ? XCircle : Info;
  const iconClass =
    variant === "success"
      ? "text-emerald-700"
      : variant === "error"
        ? "text-rose-700"
        : "text-amber-700";
  const toastClass =
    variant === "success"
      ? "border-emerald-200 bg-emerald-50"
      : variant === "error"
        ? "border-rose-200 bg-rose-50"
        : "border-amber-200 bg-amber-50";
  const closeButtonClass =
    variant === "success"
      ? "text-emerald-800/70 hover:bg-emerald-100 hover:text-emerald-950"
      : variant === "error"
        ? "text-rose-800/70 hover:bg-rose-100 hover:text-rose-950"
        : "text-amber-800/70 hover:bg-amber-100 hover:text-amber-950";

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      aria-live={variant === "error" ? "assertive" : "polite"}
      className={`fixed right-4 top-4 z-[100] flex max-w-sm items-start gap-3 rounded-xl border p-4 shadow-xl ${toastClass}`}
    >
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconClass}`} />
      <p className="flex-1 text-sm font-semibold text-heading">{message}</p>
      <button
        type="button"
        onClick={onClose}
        aria-label="Đóng thông báo"
        className={`rounded p-0.5 ${closeButtonClass}`}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
