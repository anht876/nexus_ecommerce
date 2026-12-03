import React from "react";
import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";
import { Button } from "../ui/button";

type SupportStateBlockProps = {
  state: "loading" | "empty" | "error";
  title?: string;
  description?: string;
  onRetry?: () => void;
  compact?: boolean;
};

const defaults = {
  loading: {
    title: "Đang tải dữ liệu",
    description: "Vui lòng chờ trong giây lát.",
  },
  empty: {
    title: "Chưa có dữ liệu",
    description: "Không tìm thấy kết quả nào phù hợp.",
  },
  error: {
    title: "Không tải được dữ liệu",
    description: "Đã xảy ra sự cố khi tải nội dung. Vui lòng thử lại.",
  },
};

export function SupportStateBlock({
  state,
  title,
  description,
  onRetry,
  compact = false,
}: SupportStateBlockProps) {
  const copy = defaults[state];
  const padding = compact ? "py-8" : "py-16";

  return (
    <div
      className={`flex flex-col items-center justify-center text-center px-6 ${padding}`}
      role={state === "error" ? "alert" : "status"}
      aria-live="polite"
    >
      <div
        className={`mb-3 flex h-11 w-11 items-center justify-center rounded-full ${
          state === "error"
            ? "bg-rose-50 text-rose-600"
            : state === "loading"
              ? "bg-sky-50 text-sky-600"
              : "bg-slate-100 text-slate-400"
        }`}
      >
        {state === "loading" && <Loader2 className="h-5 w-5 animate-spin" />}
        {state === "empty" && <Inbox className="h-5 w-5" />}
        {state === "error" && <AlertTriangle className="h-5 w-5" />}
      </div>

      <p className="text-sm font-bold text-slate-900">{title || copy.title}</p>
      <p className="mt-1 max-w-sm text-xs text-slate-500">
        {description || copy.description}
      </p>

      {state === "error" && onRetry && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="mt-4 text-xs"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Thử lại
        </Button>
      )}
    </div>
  );
}
