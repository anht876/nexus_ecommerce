import {
  Store,
  Gavel,
  CreditCard,
  Truck,
  Star,
  RotateCcw,
  ShoppingBag,
  ChevronRight,
  Check,
} from "lucide-react";
import type { BuyerOrderSummary } from "../../types/orderType";
import {
  formatDate,
  formatVND,
  isPaymentExpired,
} from "../../utils/orderFormatters";
import { OrderImage } from "./OrderImage";
import { OrderStatusBadge } from "./OrderStatusBadge";

interface OrderHistoryCardProps {
  order: BuyerOrderSummary;
  onOpenDetail: (
    orderId: string,
    focusSection?: "tracking" | "refund" | "payment",
  ) => void;
  onPayNow: (order: BuyerOrderSummary) => void;
  onRateOrder: (order: BuyerOrderSummary) => void;
  onReorder: (order: BuyerOrderSummary) => void;
}

export function OrderHistoryCard({
  order,
  onOpenDetail,
  onPayNow,
  onRateOrder,
  onReorder,
}: OrderHistoryCardProps) {
  const remainingItemsCount = Math.max(
    0,
    order.itemCount - order.previewItems.length,
  );
  const paymentExpired =
    order.status === "PENDING_PAYMENT" &&
    isPaymentExpired(order.paymentDeadline);

  return (
    <article className="group min-w-0 overflow-hidden rounded-lg border border-border bg-surface transition-colors duration-150 hover:border-slate-300">
      {/* Card Top Metadata Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold text-text">
            <Store
              className="h-4 w-4 shrink-0 text-text-muted"
              aria-hidden="true"
            />
            <span className="truncate">{order.sellerName}</span>
          </span>
          <span className="text-border" aria-hidden="true">
            |
          </span>
          <span className="max-w-[12rem] truncate tabular-nums text-xs font-semibold text-text-secondary">
            {order.orderCode}
          </span>
          <span className="text-text-muted" aria-hidden="true">
            ·
          </span>
          <span className="tabular-nums text-xs text-text-muted">
            Ngày đặt: {formatDate(order.createdAt)}
          </span>
          {order.isAuctionOrder && (
            <>
              <span className="text-text-muted" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                <Gavel className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Đơn từ phiên đấu giá</span>
              </span>
            </>
          )}
        </div>

        <OrderStatusBadge
          status={order.status}
          paymentMethod={order.paymentMethod}
        />
      </div>

      {/* Clickable Product Preview Area */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenDetail(order.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpenDetail(order.id);
          }
        }}
        aria-label={`Xem chi tiết đơn hàng ${order.orderCode}`}
        className="cursor-pointer px-4 py-4 transition-colors hover:bg-bg/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-5"
      >
        <div className="space-y-3">
          {order.previewItems.map((item) => (
            <div key={item.id} className="flex min-w-0 items-start gap-3.5">
              <OrderImage
                src={item.imageUrl}
                alt={item.productName}
                className="h-16 w-16 sm:h-20 sm:w-20"
              />
              <div className="min-w-0 flex-1">
                <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-text group-hover:text-primary transition-colors sm:text-[15px]">
                  {item.productName}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-muted">
                  {item.variant && <span>{item.variant}</span>}
                  {item.variant && <span aria-hidden="true">·</span>}
                  <span className="tabular-nums font-medium text-text-secondary">
                    Số lượng: {item.quantity}
                  </span>
                </div>
              </div>
              <div className="max-w-[38%] shrink-0 text-right">
                <p className="tabular-nums text-sm font-medium text-text">
                  {formatVND(item.unitPrice)}
                </p>
              </div>
            </div>
          ))}
        </div>

        {remainingItemsCount > 0 && (
          <p className="mt-3 text-xs font-medium text-text-muted">
            + {remainingItemsCount} sản phẩm khác trong đơn hàng
          </p>
        )}
      </div>

      {/* Card Footer: Payment Info, Total & Contextual Actions */}
      <div className="flex flex-col gap-3.5 border-t border-border-subtle bg-bg/40 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <CreditCard
              className="h-3.5 w-3.5 text-text-muted"
              aria-hidden="true"
            />
            <span>{order.paymentLabel}</span>
          </span>
          <span className="text-border" aria-hidden="true">
            |
          </span>
          <span className="tabular-nums">
            {order.shippingFee > 0
              ? `Phí vận chuyển: ${formatVND(order.shippingFee)}`
              : "Miễn phí vận chuyển"}
          </span>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between lg:justify-end">
          <div className="flex min-w-0 items-baseline gap-2 sm:mr-2">
            <span className="text-xs text-text-muted">Tổng thanh toán:</span>
            <span className="truncate tabular-nums text-base font-bold text-text">
              {formatVND(order.totalAmount)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Status-Specific Action */}
            {order.status === "PENDING_PAYMENT" &&
              order.paymentMethod !== "CASH_ON_DELIVERY" &&
              !paymentExpired && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPayNow(order);
                  }}
                  className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thanh toán ngay</span>
                </button>
              )}

            {paymentExpired && (
              <span className="text-xs font-medium text-warning">
                Hết hạn thanh toán
              </span>
            )}

            {order.status === "SHIPPING" && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetail(order.id, "tracking");
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Theo dõi đơn</span>
              </button>
            )}

            {order.status === "DELIVERED" && !order.hasRatedSeller && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRateOrder(order);
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <Star className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Đánh giá</span>
              </button>
            )}

            {order.status === "DELIVERED" && order.hasRatedSeller && (
              <span className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-surface-subtle px-3 text-xs font-medium text-text-muted">
                <Check
                  className="h-3.5 w-3.5 text-success"
                  aria-hidden="true"
                />
                <span>Đã đánh giá</span>
              </span>
            )}

            {(order.status === "DELIVERED" || order.status === "CANCELLED") && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onReorder(order);
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-surface px-3.5 text-xs font-semibold text-text transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <ShoppingBag
                  className="h-3.5 w-3.5 text-text-secondary"
                  aria-hidden="true"
                />
                <span>Mua lại</span>
              </button>
            )}

            {(order.status === "REFUND_PENDING" ||
              order.status === "REFUNDED") && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetail(order.id, "refund");
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-primary-border bg-primary-soft px-3.5 text-xs font-semibold text-primary transition-colors hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xem hoàn tiền</span>
              </button>
            )}

            {/* View Detail Button */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetail(order.id);
              }}
              className="inline-flex h-9 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-border bg-surface px-3.5 text-xs font-semibold text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <span>Xem chi tiết</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
