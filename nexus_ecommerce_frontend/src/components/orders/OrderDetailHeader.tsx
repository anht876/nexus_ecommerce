import {
  Check,
  CreditCard,
  Info,
  ShoppingBag,
  Star,
  Truck,
  XCircle,
} from "lucide-react";
import type { BuyerOrderDetail } from "../../types/orderType";
import { formatDateTime, isPaymentExpired } from "../../utils/orderFormatters";
import { OrderStatusBadge } from "./OrderStatusBadge";

interface OrderDetailHeaderProps {
  order: BuyerOrderDetail;
  onOpenPayment: (order: BuyerOrderDetail) => void;
  onOpenCancel: (order: BuyerOrderDetail) => void;
  onOpenRating: (order: BuyerOrderDetail) => void;
  onReorder: (order: BuyerOrderDetail) => void;
  onTrack: () => void;
}

export function OrderDetailHeader({
  order,
  onOpenPayment,
  onOpenCancel,
  onOpenRating,
  onReorder,
  onTrack,
}: OrderDetailHeaderProps) {
  const isCashOnDelivery = order.paymentMethod === "CASH_ON_DELIVERY";
  const paymentExpired =
    order.status === "PENDING_PAYMENT" &&
    isPaymentExpired(order.paymentDeadline);
  const showIneligibleCancelHint =
    (order.status === "PAID" || order.status === "PROCESSING") &&
    !order.eligibleForCancellation;

  return (
    <header className="mb-6 rounded-lg border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="tabular-nums text-xl font-bold tracking-tight text-text sm:text-2xl">
              Đơn hàng {order.orderCode}
            </h1>
            <OrderStatusBadge
              status={order.status}
              paymentMethod={order.paymentMethod}
              size="md"
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted sm:text-sm">
            <span className="tabular-nums">
              Ngày đặt: {formatDateTime(order.createdAt)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Cập nhật lần cuối: {formatDateTime(order.updatedAt)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {order.status === "PENDING_PAYMENT" &&
            !isCashOnDelivery &&
            !paymentExpired && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenPayment(order)}
                  className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                  <span>Thanh toán ngay</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenCancel(order)}
                  className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-danger-border bg-surface px-4 text-sm font-semibold text-danger transition-colors hover:bg-danger-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-2"
                >
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Hủy đơn</span>
                </button>
              </>
            )}

          {(((order.status === "PAID" || order.status === "PROCESSING") &&
            order.eligibleForCancellation) ||
            (order.status === "PENDING_PAYMENT" &&
              isCashOnDelivery &&
              !paymentExpired)) && (
            <button
              type="button"
              onClick={() => onOpenCancel(order)}
              className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-danger-border bg-surface px-4 text-sm font-semibold text-danger transition-colors hover:bg-danger-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-2"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              <span>Hủy đơn</span>
            </button>
          )}

          {order.status === "SHIPPING" && (
            <button
              type="button"
              onClick={onTrack}
              className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <Truck className="h-4 w-4" aria-hidden="true" />
              <span>Theo dõi đơn</span>
            </button>
          )}

          {order.status === "DELIVERED" && (
            <>
              {order.hasRatedSeller ? (
                <button
                  type="button"
                  disabled
                  className="inline-flex h-10 cursor-not-allowed items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-surface-subtle px-4 text-sm font-semibold text-text-muted"
                >
                  <Check className="h-4 w-4 text-success" aria-hidden="true" />
                  <span>Đã đánh giá</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenRating(order)}
                  className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  <Star className="h-4 w-4" aria-hidden="true" />
                  <span>Đánh giá người bán</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onReorder(order)}
                className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-surface px-4 text-sm font-semibold text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span>Mua lại</span>
              </button>
            </>
          )}

          {order.status === "CANCELLED" && (
            <button
              type="button"
              onClick={() => onReorder(order)}
              className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>Mua lại</span>
            </button>
          )}
        </div>
      </div>

      {paymentExpired && (
        <div className="mt-4 rounded-lg border border-warning-border bg-warning-bg px-3.5 py-2.5 text-xs text-warning sm:text-sm">
          Thời hạn thanh toán đã hết. Đơn hàng không còn nhận thanh toán trực
          tuyến.
        </div>
      )}

      {showIneligibleCancelHint && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-border bg-bg px-3.5 py-2.5 text-xs text-text-secondary sm:text-sm">
          <Info
            className="h-4 w-4 shrink-0 text-text-muted"
            aria-hidden="true"
          />
          <span>
            Đơn hàng này không còn đủ điều kiện để hủy do người bán đang hoàn
            tất đóng gói và bàn giao vận chuyển.
          </span>
        </div>
      )}
    </header>
  );
}
