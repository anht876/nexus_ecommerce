import {
  ClipboardList,
  CreditCard,
  PackageCheck,
  Truck,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Clock,
  Check,
  AlertCircle,
} from "lucide-react";
import type { BuyerOrderDetail } from "../../types/orderType";
import {
  formatDateTime,
  formatVND,
  isPaymentExpired,
} from "../../utils/orderFormatters";

interface OrderStatusTimelineProps {
  order: BuyerOrderDetail;
}

interface TimelineStep {
  key: string;
  label: string;
  timestamp?: string;
  state: "completed" | "current" | "upcoming" | "danger";
  icon:
    | "placed"
    | "paid"
    | "processing"
    | "shipping"
    | "delivered"
    | "cancelled"
    | "refund";
}

function renderStepIcon(
  icon: TimelineStep["icon"],
  state: TimelineStep["state"],
) {
  const cls = "h-4 w-4";
  if (state === "completed") {
    return <Check className={cls} aria-hidden="true" />;
  }
  switch (icon) {
    case "placed":
      return <ClipboardList className={cls} aria-hidden="true" />;
    case "paid":
      return <CreditCard className={cls} aria-hidden="true" />;
    case "processing":
      return <PackageCheck className={cls} aria-hidden="true" />;
    case "shipping":
      return <Truck className={cls} aria-hidden="true" />;
    case "delivered":
      return <CheckCircle2 className={cls} aria-hidden="true" />;
    case "cancelled":
      return <XCircle className={cls} aria-hidden="true" />;
    case "refund":
      return <RotateCcw className={cls} aria-hidden="true" />;
  }
}

function getTimestamp(
  order: BuyerOrderDetail,
  statusKey: string,
): string | undefined {
  const entry = order.statusHistory.find((h) => h.status === statusKey);
  return entry?.timestamp;
}

function buildSteps(order: BuyerOrderDetail): TimelineStep[] {
  // 1. Cancelled Flow
  if (order.status === "CANCELLED") {
    return [
      {
        key: "PLACED",
        label: "Đã đặt hàng",
        timestamp: getTimestamp(order, "PLACED") || order.createdAt,
        state: "completed",
        icon: "placed",
      },
      {
        key: "CANCELLED",
        label: "Đã hủy",
        timestamp: getTimestamp(order, "CANCELLED") || order.updatedAt,
        state: "danger",
        icon: "cancelled",
      },
    ];
  }

  // 2. Refund Flow
  if (order.status === "REFUND_PENDING" || order.status === "REFUNDED") {
    const isCompleted = order.status === "REFUNDED";
    return [
      {
        key: "PAID",
        label:
          order.paymentMethod === "CASH_ON_DELIVERY"
            ? "Thanh toán khi nhận hàng"
            : "Đã thanh toán",
        timestamp: getTimestamp(order, "PAID") || order.createdAt,
        state: "completed",
        icon: "paid",
      },
      {
        key: "REFUND_REQUESTED",
        label: "Yêu cầu hoàn tiền",
        timestamp:
          getTimestamp(order, "REFUND_REQUESTED") || order.refund?.requestedAt,
        state: "completed",
        icon: "refund",
      },
      {
        key: "REFUND_PENDING",
        label: "Đang xử lý hoàn tiền",
        timestamp: getTimestamp(order, "REFUND_PENDING"),
        state: isCompleted ? "completed" : "current",
        icon: "refund",
      },
      {
        key: "REFUNDED",
        label: "Đã hoàn tiền",
        timestamp: getTimestamp(order, "REFUNDED") || order.refund?.completedAt,
        state: isCompleted ? "completed" : "upcoming",
        icon: "delivered",
      },
    ];
  }

  // 3. Standard Fulfillment Flow
  const statusOrder = [
    "PENDING_PAYMENT",
    "PAID",
    "PROCESSING",
    "SHIPPING",
    "DELIVERED",
  ];
  const currentIdx = statusOrder.indexOf(order.status);

  const defs: Array<{
    key: string;
    historyKey: string;
    label: string;
    icon: TimelineStep["icon"];
  }> = [
    {
      key: "PENDING_PAYMENT",
      historyKey: "PLACED",
      label: "Đã đặt hàng",
      icon: "placed",
    },
    {
      key: "PAID",
      historyKey: "PAID",
      label:
        order.paymentMethod === "CASH_ON_DELIVERY"
          ? "Thanh toán khi nhận hàng"
          : "Đã thanh toán",
      icon: "paid",
    },
    {
      key: "PROCESSING",
      historyKey: "PROCESSING",
      label: "Đang xử lý",
      icon: "processing",
    },
    {
      key: "SHIPPING",
      historyKey: "SHIPPING",
      label: "Đang giao",
      icon: "shipping",
    },
    {
      key: "DELIVERED",
      historyKey: "DELIVERED",
      label: "Đã giao",
      icon: "delivered",
    },
  ];

  return defs.map((def, index) => {
    let state: TimelineStep["state"] = "upcoming";
    if (order.status === "DELIVERED") {
      state = "completed";
    } else if (index < currentIdx) {
      state = "completed";
    } else if (index === currentIdx) {
      state = "current";
    }

    return {
      key: def.key,
      label: def.label,
      timestamp:
        def.historyKey === "PLACED"
          ? getTimestamp(order, "PLACED") || order.createdAt
          : getTimestamp(order, def.historyKey),
      state,
      icon: def.icon,
    };
  });
}

export function OrderStatusTimeline({ order }: OrderStatusTimelineProps) {
  const steps = buildSteps(order);
  const isCashOnDelivery = order.paymentMethod === "CASH_ON_DELIVERY";
  const paymentExpired =
    order.status === "PENDING_PAYMENT" &&
    isPaymentExpired(order.paymentDeadline);
  const paymentCancelled = order.paymentStatus === "CANCELLED";

  return (
    <section
      aria-label="Tiến trình đơn hàng"
      className="rounded-lg border border-border bg-surface p-5 sm:p-6"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text">
          Tiến trình đơn hàng
        </h2>
        {(order.status === "REFUND_PENDING" || order.status === "REFUNDED") &&
          order.refund && (
            <p className="tabular-nums text-sm font-medium text-text-secondary">
              Số tiền hoàn:{" "}
              <span className="font-semibold text-text">
                {formatVND(order.refund.amount)}
              </span>
            </p>
          )}
      </div>

      {/* Desktop Horizontal Stepper */}
      <ol className="hidden md:flex md:items-start md:justify-between">
        {steps.map((step, idx) => {
          const isLast = idx === steps.length - 1;
          const nextStep = steps[idx + 1];
          const connectorFilled =
            step.state === "completed" &&
            nextStep &&
            (nextStep.state === "completed" || nextStep.state === "current");
          const connectorDanger = nextStep?.state === "danger";

          const circleClass =
            step.state === "completed"
              ? "border-primary bg-primary text-white"
              : step.state === "current"
                ? "border-primary bg-primary-soft text-primary ring-4 ring-primary/10"
                : step.state === "danger"
                  ? "border-danger bg-danger-bg text-danger ring-4 ring-red-100"
                  : "border-border bg-surface text-text-muted";

          return (
            <li
              key={step.key}
              className="relative flex flex-1 flex-col items-center text-center"
            >
              {!isLast && (
                <div
                  aria-hidden="true"
                  className={`absolute left-[calc(50%+20px)] right-[calc(-50%+20px)] top-4 h-0.5 ${
                    connectorDanger
                      ? "bg-danger-border"
                      : connectorFilled
                        ? "bg-primary"
                        : "bg-border"
                  }`}
                />
              )}

              <div
                className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 transition-colors ${circleClass}`}
              >
                {renderStepIcon(step.icon, step.state)}
              </div>

              <div className="mt-3 px-2">
                <p
                  className={`text-sm font-semibold ${
                    step.state === "danger"
                      ? "text-danger"
                      : step.state === "upcoming"
                        ? "text-text-muted"
                        : "text-text"
                  }`}
                >
                  {step.label}
                </p>
                <p className="mt-0.5 tabular-nums text-xs text-text-muted">
                  {step.timestamp
                    ? formatDateTime(step.timestamp)
                    : step.state === "current"
                      ? "Đang thực hiện"
                      : "Chưa thực hiện"}
                </p>
              </div>
            </li>
          );
        })}
      </ol>

      {/* Mobile Vertical Timeline */}
      <ol className="space-y-4 md:hidden">
        {steps.map((step, idx) => {
          const isLast = idx === steps.length - 1;
          const circleClass =
            step.state === "completed"
              ? "border-primary bg-primary text-white"
              : step.state === "current"
                ? "border-primary bg-primary-soft text-primary"
                : step.state === "danger"
                  ? "border-danger bg-danger-bg text-danger"
                  : "border-border bg-surface text-text-muted";

          return (
            <li key={step.key} className="relative flex items-start gap-3.5">
              {!isLast && (
                <span
                  aria-hidden="true"
                  className={`absolute left-4 top-8 -ml-px h-[calc(100%+4px)] w-0.5 ${
                    step.state === "completed" ? "bg-primary" : "bg-border"
                  }`}
                />
              )}
              <div
                className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 ${circleClass}`}
              >
                {renderStepIcon(step.icon, step.state)}
              </div>
              <div className="min-w-0 flex-1 pt-0.5">
                <p
                  className={`text-sm font-semibold ${
                    step.state === "danger"
                      ? "text-danger"
                      : step.state === "upcoming"
                        ? "text-text-muted"
                        : "text-text"
                  }`}
                >
                  {step.label}
                </p>
                <p className="mt-0.5 tabular-nums text-xs text-text-muted">
                  {step.timestamp
                    ? formatDateTime(step.timestamp)
                    : step.state === "current"
                      ? "Đang thực hiện"
                      : "Chưa thực hiện"}
                </p>
              </div>
            </li>
          );
        })}
      </ol>

      {/* Cancellation Reason Callout */}
      {order.status === "CANCELLED" && order.cancellationReason && (
        <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-danger-border bg-danger-bg px-4 py-3 text-sm text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <span className="font-semibold">Lý do hủy đơn: </span>
            <span>{order.cancellationReason}</span>
          </div>
        </div>
      )}

      {order.status === "PENDING_PAYMENT" && (
        <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning">
          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            {isCashOnDelivery
              ? "Đơn hàng đã ghi nhận. Bạn sẽ thanh toán khi nhận hàng."
              : paymentCancelled
                ? "Thanh toán đã hủy. Bạn có thể thực hiện thanh toán lại."
                : paymentExpired
                  ? "Thời hạn thanh toán đã hết. Đơn hàng không còn nhận thanh toán trực tuyến."
                  : "Đơn hàng đang chờ xác nhận thanh toán. Vui lòng hoàn tất thanh toán để người bán tiến hành đóng gói và giao hàng."}
          </p>
        </div>
      )}
    </section>
  );
}
