import {
  AlertCircle,
  PackageOpen,
  RefreshCw,
  SearchX,
  ShoppingBag,
} from "lucide-react";

type OrderHistoryStateKind = "error" | "empty" | "filtered";

interface OrderHistoryStateProps {
  kind: OrderHistoryStateKind;
  onRetry?: () => void;
  onNavigateHome?: () => void;
  onResetFilters?: () => void;
}

const STATE_CONTENT = {
  error: {
    title: "Không thể tải danh sách đơn hàng",
    message:
      "Kết nối đang tạm thời gián đoạn. Bạn vui lòng thử tải lại trang sau giây lát.",
  },
  empty: {
    title: "Bạn chưa có đơn hàng nào.",
    message:
      "Khám phá hàng nghìn sản phẩm tuyển chọn và các phiên đấu giá đang diễn ra trên Nexus.",
  },
  filtered: {
    title: "Không tìm thấy đơn hàng phù hợp.",
    message:
      "Hãy thử điều chỉnh từ khóa tìm kiếm, khoảng thời gian hoặc trạng thái đơn hàng.",
  },
} as const;

export function OrderHistoryState({
  kind,
  onRetry,
  onNavigateHome,
  onResetFilters,
}: OrderHistoryStateProps) {
  const content = STATE_CONTENT[kind];
  const Icon =
    kind === "error" ? AlertCircle : kind === "empty" ? PackageOpen : SearchX;
  const action =
    kind === "error"
      ? onRetry
      : kind === "empty"
        ? onNavigateHome
        : onResetFilters;

  return (
    <section
      role={kind === "error" ? "alert" : undefined}
      className="flex flex-col items-center justify-center rounded-lg border border-border bg-surface px-6 py-14 text-center"
    >
      <span
        className={`flex h-12 w-12 items-center justify-center rounded-full ${
          kind === "error"
            ? "bg-danger-bg text-danger"
            : kind === "empty"
              ? "bg-primary-soft text-primary"
              : "bg-surface-subtle text-text-muted"
        }`}
      >
        <Icon className="h-6 w-6" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-base font-semibold text-text">
        {content.title}
      </h2>
      <p className="mt-1.5 max-w-sm text-sm text-text-secondary">
        {content.message}
      </p>
      {action && (
        <button
          type="button"
          onClick={action}
          className={`mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
            kind === "filtered"
              ? "border border-border bg-surface text-text hover:border-primary hover:text-primary"
              : "bg-primary text-white hover:bg-primary-hover"
          }`}
        >
          {kind === "error" && (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          {kind === "empty" && (
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {kind === "error"
              ? "Thử lại"
              : kind === "empty"
                ? "Khám phá sản phẩm"
                : "Xóa bộ lọc"}
          </span>
        </button>
      )}
    </section>
  );
}
