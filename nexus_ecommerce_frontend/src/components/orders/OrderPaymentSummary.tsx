import { FileText, CreditCard } from "lucide-react";
import type { BuyerOrderDetail } from "../../types/orderType";
import { formatVND, PAYMENT_STATUS_LABEL } from "../../utils/orderFormatters";

interface OrderPaymentSummaryProps {
  order: BuyerOrderDetail;
  onViewInvoice: () => void;
}

export function OrderPaymentSummary({
  order,
  onViewInvoice,
}: OrderPaymentSummaryProps) {
  const isCashOnDelivery = order.paymentMethod === "CASH_ON_DELIVERY";
  const paymentStatusText = isCashOnDelivery
    ? "Thanh toán khi nhận hàng"
    : PAYMENT_STATUS_LABEL[order.paymentStatus];

  const paymentStatusColor =
    order.paymentStatus === "PAID" || order.paymentStatus === "REFUNDED"
      ? "text-success"
      : order.paymentStatus === "UNPAID" ||
          order.paymentStatus === "REFUND_PENDING"
        ? "text-warning"
        : "text-danger";

  return (
    <section
      aria-label="Tóm tắt thanh toán"
      className="rounded-lg border border-border bg-surface p-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-3.5">
        <h2 className="text-base font-semibold text-text">
          Tóm tắt thanh toán
        </h2>
      </div>

      <dl className="mt-4 space-y-2.5 text-sm">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-text-secondary">Tạm tính</dt>
          <dd className="tabular-nums font-medium text-text">
            {formatVND(order.subtotal)}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-text-secondary">Phí vận chuyển</dt>
          <dd className="tabular-nums font-medium text-text">
            {order.shippingFee > 0 ? formatVND(order.shippingFee) : "Miễn phí"}
          </dd>
        </div>

        {order.discountAmount > 0 && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-text-secondary">
              Giảm giá / Voucher
              {order.voucherCode && (
                <span className="ml-1.5 text-xs font-medium text-primary">
                  ({order.voucherCode})
                </span>
              )}
            </dt>
            <dd className="tabular-nums font-medium text-success">
              -{formatVND(order.discountAmount)}
            </dd>
          </div>
        )}

        <div className="flex items-baseline justify-between gap-2 border-t border-border-subtle pt-3">
          <dt className="font-semibold text-text">Tổng tiền</dt>
          <dd className="tabular-nums text-lg font-bold text-text">
            {formatVND(order.totalAmount)}
          </dd>
        </div>
      </dl>

      <div className="mt-4 space-y-2 border-t border-border-subtle pt-4 text-sm">
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-text-muted">
            <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Phương thức</span>
          </span>
          <span className="text-right font-medium text-text">
            {order.paymentLabel}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-text-muted">Trạng thái thanh toán</span>
          <span className={`text-right font-semibold ${paymentStatusColor}`}>
            {paymentStatusText}
          </span>
        </div>
      </div>

      {order.paymentStatus === "PAID" && (
        <div className="mt-5">
          <button
            type="button"
            onClick={onViewInvoice}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-semibold text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>Xem hóa đơn</span>
          </button>
        </div>
      )}
    </section>
  );
}
