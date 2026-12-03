import { useEffect } from "react";
import { Download, X } from "lucide-react";
import type { BuyerOrderInvoice } from "../../types/orderApiType";
import type { BuyerOrderDetail } from "../../types/orderType";
import {
  formatDateTime,
  formatVND,
  PAYMENT_STATUS_LABEL,
} from "../../utils/orderFormatters";

interface InvoicePreviewDialogProps {
  isOpen: boolean;
  order: BuyerOrderDetail | null;
  invoice: BuyerOrderInvoice | null;
  isLoading: boolean;
  paymentConfirmed: boolean;
  onClose: () => void;
  onDownload?: () => void;
}

export function InvoicePreviewDialog({
  isOpen,
  order,
  invoice,
  isLoading,
  paymentConfirmed,
  onClose,
  onDownload,
}: InvoicePreviewDialogProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !order) return null;

  const fullAddress = [
    order.shippingAddress.addressLine,
    order.shippingAddress.ward,
    order.shippingAddress.district,
    order.shippingAddress.city,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-dialog-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-lg border border-border bg-surface shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border-subtle px-6 py-4">
          <div>
            <h2
              id="invoice-dialog-title"
              className="text-base font-bold text-text"
            >
              Biên nhận giao dịch Nexus
            </h2>
            <p className="tabular-nums text-xs text-text-muted">
              {invoice?.invoiceNumber || order.orderCode}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng xem trước hóa đơn"
            className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface-subtle hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5 text-sm">
          {isLoading && !invoice && (
            <p className="rounded-lg bg-bg px-4 py-3 text-sm text-text-secondary">
              Đang chuẩn bị biên nhận...
            </p>
          )}
          {!paymentConfirmed && (
            <p className="rounded-lg bg-warning-surface px-4 py-3 text-sm text-warning-text">
              Biên nhận sẽ có sau khi thanh toán được xác nhận. Với đơn thanh
              toán khi nhận hàng, vui lòng chờ giao hàng và xác nhận đã thu
              tiền.
            </p>
          )}
          {paymentConfirmed &&
            invoice &&
            !invoice.downloadUrl &&
            !isLoading && (
              <p className="rounded-lg bg-warning-surface px-4 py-3 text-sm text-warning-text">
                Biên nhận đang được chuẩn bị. Vui lòng thử lại sau ít phút.
              </p>
            )}
          {/* Header Grid */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-border-subtle bg-bg p-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-text-muted">Người mua</p>
              <p className="mt-1 font-semibold text-text">
                {order.shippingAddress.recipientName}
              </p>
              <p className="tabular-nums text-xs text-text-secondary">
                {order.shippingAddress.phone}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                {fullAddress}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-medium text-text-muted">
                Thông tin hóa đơn
              </p>
              <p className="mt-1 tabular-nums font-semibold text-text">
                {order.orderCode}
              </p>
              <p className="tabular-nums text-xs text-text-secondary">
                Ngày tạo: {formatDateTime(order.createdAt)}
              </p>
              <p className="mt-1 text-xs text-text-secondary">
                Người bán:{" "}
                <span className="font-medium text-text">
                  {order.sellerName}
                </span>
              </p>
            </div>
          </div>

          {/* Items Table */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="pb-2.5 font-semibold">Sản phẩm</th>
                  <th className="pb-2.5 text-center font-semibold">SL</th>
                  <th className="pb-2.5 text-right font-semibold">
                    Thành tiền
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {order.items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 pr-3">
                      <p className="font-medium text-text">
                        {item.productName}
                      </p>
                      {item.sku && (
                        <p className="tabular-nums text-xs text-text-muted">
                          SKU: {item.sku}
                        </p>
                      )}
                    </td>
                    <td className="py-3 text-center tabular-nums text-text-secondary">
                      {item.quantity}
                    </td>
                    <td className="py-3 text-right tabular-nums font-medium text-text">
                      {formatVND(item.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="space-y-2 border-t border-border pt-4 text-sm">
            <div className="flex justify-between text-text-secondary">
              <span>Tạm tính</span>
              <span className="tabular-nums">{formatVND(order.subtotal)}</span>
            </div>
            <div className="flex justify-between text-text-secondary">
              <span>Phí vận chuyển</span>
              <span className="tabular-nums">
                {order.shippingFee > 0
                  ? formatVND(order.shippingFee)
                  : "Miễn phí"}
              </span>
            </div>
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-success">
                <span>Giảm giá / Voucher</span>
                <span className="tabular-nums">
                  -{formatVND(order.discountAmount)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-border-subtle pt-2.5 text-base font-bold text-text">
              <span>Tổng thanh toán</span>
              <span className="tabular-nums">
                {formatVND(Number(invoice?.totalAmount ?? order.totalAmount))}
              </span>
            </div>
            <div className="flex justify-between text-xs text-text-muted">
              <span>Phương thức: {order.paymentLabel}</span>
              <span>
                Trạng thái: {PAYMENT_STATUS_LABEL[order.paymentStatus]}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-border-subtle bg-bg/50 px-6 py-3.5 rounded-b-lg">
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              disabled={!paymentConfirmed || !invoice?.downloadUrl}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-xs font-semibold text-text transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tải hóa đơn</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center justify-center rounded-lg bg-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
