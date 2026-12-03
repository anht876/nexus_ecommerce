import React from "react";
import { AlertTriangle, CheckCircle2, Clock, XCircle } from "lucide-react";
import { formatVnd } from "../../lib/format";
import { readAmount } from "../../commerce/paymentOutcome";
import type { PaymentOutcome } from "../../commerce/paymentOutcome";
import type { PaymentStatus } from "../../types/checkoutType";

type PaymentResultCardProps = {
  outcome: PaymentOutcome;
  status: PaymentStatus;
  settling: boolean;
};

const COPY: Record<
  PaymentOutcome,
  { title: string; body: string; tone: string }
> = {
  PAID: {
    title: "Thanh toán thành công",
    body: "Đơn hàng của bạn đã được xác nhận. Người bán sẽ chuẩn bị hàng và gửi đi trong thời gian sớm nhất.",
    tone: "text-success",
  },
  FAILED: {
    title: "Thanh toán không thành công",
    body: "Giao dịch đã bị hủy hoặc ngân hàng từ chối. Tiền chưa bị trừ, bạn có thể thử thanh toán lại.",
    tone: "text-danger",
  },
  PENDING: {
    title: "Đang chờ xác nhận thanh toán",
    body: "Ngân hàng chưa gửi kết quả về. Đơn hàng vẫn được giữ, bạn không cần thanh toán lại.",
    tone: "text-warning-text",
  },
};

const Row: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-start justify-between gap-4 py-2">
    <span className="text-xs text-muted">{label}</span>
    <span className="text-right text-xs font-semibold text-heading">
      {value}
    </span>
  </div>
);

export const PaymentResultCard: React.FC<PaymentResultCardProps> = ({
  outcome,
  status,
  settling,
}) => {
  const copy = COPY[outcome];
  const isCancelled = status.status.toUpperCase() === "CANCELLED";
  const amount = readAmount(status);

  const Icon =
    outcome === "PAID" ? CheckCircle2 : outcome === "FAILED" ? XCircle : Clock;

  return (
    <section className="rounded-3xl border border-border bg-white p-6 md:p-8">
      <div className="flex flex-col items-center text-center">
        <Icon className={`size-12 ${copy.tone}`} aria-hidden="true" />
        <h1 className="mt-3 text-2xl font-black text-heading">{copy.title}</h1>
        <p className="mt-2 max-w-prose text-sm text-text-secondary">
          {isCancelled
            ? "Thanh toán đã hủy. Bạn có thể thực hiện thanh toán lại."
            : copy.body}
        </p>
        {settling && (
          <p
            className="mt-3 flex items-center gap-2 text-xs text-muted"
            role="status"
          >
            <Clock className="size-3.5 animate-pulse" aria-hidden="true" />
            Đang kiểm tra lại với ngân hàng…
          </p>
        )}
      </div>

      <dl className="mt-6 divide-y divide-border border-t border-border">
        <Row label="Mã đơn hàng" value={status.orderId} />
        {amount !== null && amount > 0 && (
          <Row label="Số tiền" value={formatVnd(amount)} />
        )}
        {status.paymentMethod && (
          <Row label="Phương thức" value={status.paymentMethod} />
        )}
        {status.providerReference && (
          <Row label="Mã giao dịch" value={status.providerReference} />
        )}
        {status.paidAt && (
          <Row
            label="Thời điểm thanh toán"
            value={new Date(status.paidAt).toLocaleString("vi-VN")}
          />
        )}
      </dl>

      {outcome === "FAILED" && status.failureCode && (
        <p className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-surface p-3 text-xs text-text-secondary">
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-warning"
            aria-hidden="true"
          />
          Thanh toán chưa hoàn tất. Vui lòng thử lại hoặc chọn phương thức khác.
        </p>
      )}
    </section>
  );
};
