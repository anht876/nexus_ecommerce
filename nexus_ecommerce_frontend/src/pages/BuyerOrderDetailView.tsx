import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, RefreshCw } from "lucide-react";
import type { BuyerOrderDetail } from "../types/orderType";
import { formatDateTime } from "../utils/orderFormatters";
import { OrderStatusBadge } from "../components/orders/OrderStatusBadge";
import { OrderStatusTimeline } from "../components/orders/OrderStatusTimeline";
import { OrderItemsSection } from "../components/orders/OrderItemsSection";
import { OrderShippingInfo } from "../components/orders/OrderShippingInfo";
import { OrderPaymentSummary } from "../components/orders/OrderPaymentSummary";
import { OrderRefundSection } from "../components/orders/OrderRefundSection";
import { OrderDetailHeader } from "../components/orders/OrderDetailHeader";
import { OrderDetailNotes } from "../components/orders/OrderDetailNotes";

interface BuyerOrderDetailViewProps {
  order: BuyerOrderDetail | null;
  isLoading: boolean;
  errorMessage: string | null;
  initialFocusSection?: "tracking" | "refund" | "payment" | null;
  onBack: () => void;
  onNavigateHome: () => void;
  onRetry: () => void;
  onOpenPayment: (order: BuyerOrderDetail) => void;
  onOpenCancel: (order: BuyerOrderDetail) => void;
  onOpenRating: (order: BuyerOrderDetail) => void;
  onReorder: (order: BuyerOrderDetail) => void;
  onViewInvoice: (order: BuyerOrderDetail) => void;
  onCopyTracking: (code: string) => void;
}

function DetailSkeleton() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse overflow-hidden px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="mb-4 h-4 w-48 rounded bg-slate-200" />
      <div className="mb-6 h-36 rounded-lg border border-border bg-surface" />
      <div className="mb-6 h-28 rounded-lg border border-border bg-surface" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="h-96 rounded-lg border border-border bg-surface lg:col-span-8" />
        <div className="h-72 rounded-lg border border-border bg-surface lg:col-span-4" />
      </div>
    </div>
  );
}

function DetailState({
  errorMessage,
  onRetry,
  onBack,
}: Pick<BuyerOrderDetailViewProps, "errorMessage" | "onRetry" | "onBack">) {
  return (
    <div className="mx-auto flex max-w-6xl overflow-hidden px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <section
        role={errorMessage ? "alert" : undefined}
        className="flex w-full flex-col items-center justify-center rounded-lg border border-border bg-surface px-6 py-14 text-center"
      >
        <h1 className="text-lg font-semibold text-text">
          {errorMessage ?? "Không tìm thấy đơn hàng"}
        </h1>
        <p className="mt-2 max-w-md text-sm text-text-secondary">
          Bạn có thể quay lại danh sách để chọn đơn hàng khác.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {errorMessage && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Thử lại</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-5 text-sm font-semibold text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Quay lại đơn hàng</span>
          </button>
        </div>
      </section>
    </div>
  );
}

export function BuyerOrderDetailView({
  order,
  isLoading,
  errorMessage,
  initialFocusSection,
  onBack,
  onNavigateHome,
  onRetry,
  onOpenPayment,
  onOpenCancel,
  onOpenRating,
  onReorder,
  onViewInvoice,
  onCopyTracking,
}: BuyerOrderDetailViewProps) {
  const [trackingExpanded, setTrackingExpanded] = useState(false);

  useEffect(() => {
    setTrackingExpanded(initialFocusSection === "tracking");
  }, [initialFocusSection, order?.id]);

  if (isLoading) return <DetailSkeleton />;
  if (!order || errorMessage) {
    return (
      <DetailState
        errorMessage={errorMessage}
        onRetry={onRetry}
        onBack={onBack}
      />
    );
  }

  const handleTrackScroll = () => {
    setTrackingExpanded(true);
    setTimeout(() => {
      document
        .getElementById("shipping-tracking-timeline")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  };

  return (
    <div className="mx-auto max-w-6xl overflow-hidden px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <nav
        aria-label="Điều hướng phân cấp"
        className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-text-muted"
      >
        <button
          type="button"
          onClick={onNavigateHome}
          className="rounded transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Trang chủ
        </button>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <button
          type="button"
          onClick={onBack}
          className="rounded transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Đơn hàng
        </button>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="font-medium text-text">Chi tiết đơn hàng</span>
      </nav>

      <div className="mb-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-text-secondary transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại đơn hàng</span>
        </button>
      </div>

      <OrderDetailHeader
        order={order}
        onOpenPayment={onOpenPayment}
        onOpenCancel={onOpenCancel}
        onOpenRating={onOpenRating}
        onReorder={onReorder}
        onTrack={handleTrackScroll}
      />

      <div className="mb-6">
        <OrderStatusTimeline order={order} />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <OrderItemsSection order={order} />
          <OrderShippingInfo
            order={order}
            trackingExpanded={trackingExpanded}
            onToggleTracking={() =>
              setTrackingExpanded((previous) => !previous)
            }
            onCopyTracking={onCopyTracking}
          />
          {(order.status === "REFUND_PENDING" || order.status === "REFUNDED") &&
            order.refund && <OrderRefundSection refund={order.refund} />}
          <OrderDetailNotes order={order} />
        </div>
        <div className="space-y-6 lg:col-span-4">
          <OrderPaymentSummary
            order={order}
            onViewInvoice={() => onViewInvoice(order)}
          />
        </div>
      </div>
    </div>
  );
}
