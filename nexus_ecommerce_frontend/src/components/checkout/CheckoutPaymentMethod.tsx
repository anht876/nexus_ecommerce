import React from "react";
import { Banknote, CreditCard, QrCode } from "lucide-react";
import type { CheckoutPaymentMethod as PaymentMethod } from "../../types/checkoutType";

interface CheckoutPaymentMethodProps {
  value: PaymentMethod;
  onChange: (value: PaymentMethod) => void;
}

export const CheckoutPaymentMethod: React.FC<CheckoutPaymentMethodProps> = ({
  value,
  onChange,
}) => (
  <section className="rounded-2xl border border-border bg-white p-5 shadow-xs">
    <div className="mb-5 flex items-center gap-3">
      <span className="rounded-full bg-primary/10 p-2 text-primary">
        <CreditCard className="h-5 w-5" />
      </span>
      <div>
        <h2 className="font-extrabold text-heading">Phương thức thanh toán</h2>
        <p className="text-xs text-text-secondary">
          Chọn cách thanh toán phù hợp với bạn.
        </p>
      </div>
    </div>
    <button
      type="button"
      onClick={() => onChange("PAYOS")}
      className={`flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
        value === "PAYOS"
          ? "border-primary bg-primary/5 text-primary"
          : "border-border text-text-secondary hover:border-primary/50"
      }`}
      aria-pressed={value === "PAYOS"}
    >
      <QrCode className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <span>
        <span className="block font-bold">Thanh toán trực tuyến</span>
        <span className="mt-1 block text-xs">
          Bạn sẽ được chuyển tới cổng thanh toán để quét mã QR hoặc chuyển khoản
          ngân hàng.
        </span>
      </span>
    </button>
    <button
      type="button"
      onClick={() => onChange("CASH_ON_DELIVERY")}
      className={`mt-3 flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
        value === "CASH_ON_DELIVERY"
          ? "border-primary bg-primary/5 text-primary"
          : "border-border text-text-secondary hover:border-primary/50"
      }`}
      aria-pressed={value === "CASH_ON_DELIVERY"}
    >
      <Banknote className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <span>
        <span className="block font-bold">Nhận hàng rồi thanh toán</span>
        <span className="mt-1 block text-xs">
          Thanh toán trực tiếp khi nhận đủ hàng.
        </span>
      </span>
    </button>
  </section>
);
