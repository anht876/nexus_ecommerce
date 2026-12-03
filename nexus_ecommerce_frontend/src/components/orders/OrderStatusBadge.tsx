import {
  Clock,
  CreditCard,
  PackageCheck,
  Truck,
  CheckCircle2,
  XCircle,
  RotateCcw,
} from "lucide-react";
import type { OrderStatus } from "../../types/orderType";
import {
  ORDER_STATUS_META,
  orderStatusLabel,
} from "../../utils/orderFormatters";

interface OrderStatusBadgeProps {
  status: OrderStatus;
  paymentMethod?: string;
  size?: "sm" | "md";
}

function getStatusIcon(status: OrderStatus) {
  switch (status) {
    case "PENDING_PAYMENT":
      return <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "PAID":
      return <CreditCard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "PROCESSING":
      return (
        <PackageCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      );
    case "SHIPPING":
      return <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "DELIVERED":
      return (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      );
    case "CANCELLED":
      return <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "REFUND_PENDING":
    case "REFUNDED":
      return <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function OrderStatusBadge({
  status,
  paymentMethod,
  size = "sm",
}: OrderStatusBadgeProps) {
  const meta = ORDER_STATUS_META[status];
  const sizeClass =
    size === "md" ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-xs";

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border font-medium ${sizeClass} ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
    >
      {getStatusIcon(status)}
      <span>{orderStatusLabel(status, paymentMethod)}</span>
    </span>
  );
}
