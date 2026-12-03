import { useEffect, useState } from "react";
import {
  X,
  Banknote,
  CreditCard,
  ShieldCheck,
  Loader2,
  QrCode,
} from "lucide-react";
import { formatVND } from "../../utils/orderFormatters";
import type { BuyerPaymentMethod } from "../../types/paymentType";

interface PaymentDialogProps {
  isOpen: boolean;
  orderCode: string;
  totalAmount: number;
  defaultMethod?: string;
  allowCashOnDelivery: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (selectedMethod: BuyerPaymentMethod) => void;
}

const PAYMENT_OPTIONS: Array<{
  id: BuyerPaymentMethod;
  label: string;
  description: string;
  icon: typeof CreditCard;
}> = [
  {
    id: "PAYOS",
    label: "Thanh toán trực tuyến",
    description: "Quét mã QR hoặc chuyển khoản ngân hàng",
    icon: QrCode,
  },
  {
    id: "CASH_ON_DELIVERY",
    label: "Nhận hàng rồi thanh toán",
    description: "Thanh toán trực tiếp khi nhận đủ hàng",
    icon: Banknote,
  },
];

export function PaymentDialog({
  isOpen,
  orderCode,
  totalAmount,
  defaultMethod,
  allowCashOnDelivery,
  isSubmitting,
  onClose,
  onConfirm,
}: PaymentDialogProps) {
  const availableOptions = PAYMENT_OPTIONS.filter(
    (option) => allowCashOnDelivery || option.id !== "CASH_ON_DELIVERY",
  );
  const [selectedMethod, setSelectedMethod] = useState<BuyerPaymentMethod>(
    PAYMENT_OPTIONS[0].id,
  );

  useEffect(() => {
    if (!isOpen) return;
    const matched = availableOptions.find(
      (option) => option.id === defaultMethod,
    );
    setSelectedMethod(matched ? matched.id : availableOptions[0].id);
  }, [allowCashOnDelivery, defaultMethod, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    onConfirm(selectedMethod);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-dialog-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-lg border border-border bg-surface shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div>
            <h2
              id="payment-dialog-title"
              className="text-base font-bold text-text"
            >
              Thanh toán đơn hàng
            </h2>
            <p className="mt-0.5 tabular-nums text-xs text-text-muted">
              {orderCode}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Đóng hộp thoại thanh toán"
            className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface-subtle hover:text-text disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="px-5 py-4">
            <div className="flex items-center justify-between rounded-lg border border-border bg-bg px-4 py-3">
              <span className="text-sm text-text-secondary">
                Số tiền cần thanh toán
              </span>
              <span className="tabular-nums text-lg font-bold text-primary">
                {formatVND(totalAmount)}
              </span>
            </div>

            <fieldset className="mt-4 space-y-2.5">
              <legend className="mb-2 text-xs font-semibold text-text">
                Chọn phương thức thanh toán
              </legend>
              {availableOptions.map((option) => {
                const Icon = option.icon;
                const isSelected = selectedMethod === option.id;
                return (
                  <label
                    key={option.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition-colors ${
                      isSelected
                        ? "border-primary bg-primary-soft/60"
                        : "border-border bg-surface hover:bg-bg"
                    }`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value={option.id}
                      checked={isSelected}
                      onChange={() => setSelectedMethod(option.id)}
                      disabled={isSubmitting}
                      className="mt-1 h-4 w-4 accent-primary"
                    />
                    <Icon
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        isSelected ? "text-primary" : "text-text-muted"
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-text">
                        {option.label}
                      </p>
                      <p className="text-xs text-text-muted">
                        {option.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </fieldset>

            <div className="mt-4 flex items-center gap-2 text-xs text-text-muted">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-success"
                aria-hidden="true"
              />
              <span>
                Giao dịch được bảo vệ bởi chính sách đảm bảo người mua Nexus.
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-border-subtle bg-bg/50 px-5 py-3.5 rounded-b-lg">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              {isSubmitting && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>
                {isSubmitting
                  ? "Đang xác nhận..."
                  : selectedMethod === "CASH_ON_DELIVERY"
                    ? "Xác nhận nhận hàng và thanh toán sau"
                    : "Tiếp tục thanh toán"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
