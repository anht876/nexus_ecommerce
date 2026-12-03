import { RotateCcw, CheckCircle2, Clock } from "lucide-react";
import type { OrderRefundInfo } from "../../types/orderType";
import { formatDateTime, formatVND } from "../../utils/orderFormatters";

interface OrderRefundSectionProps {
  refund: OrderRefundInfo;
}

export function OrderRefundSection({ refund }: OrderRefundSectionProps) {
  const isCompleted = refund.status === "REFUNDED";

  return (
    <section
      id="order-refund-section"
      aria-label="Thông tin hoàn tiền"
      className="rounded-lg border border-border bg-surface p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3.5">
        <div className="flex items-center gap-2">
          <RotateCcw className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold text-text">
            Thông tin hoàn tiền
          </h2>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium ${
            isCompleted
              ? "border-success-border bg-success-bg text-success"
              : "border-warning-border bg-warning-bg text-warning"
          }`}
        >
          {isCompleted ? (
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{refund.statusLabel}</span>
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-text-muted">Số tiền hoàn</dt>
          <dd className="mt-1 tabular-nums text-base font-bold text-text">
            {formatVND(refund.amount)}
          </dd>
        </div>

        <div>
          <dt className="text-xs text-text-muted">Ngày yêu cầu</dt>
          <dd className="mt-1 tabular-nums font-medium text-text">
            {formatDateTime(refund.requestedAt)}
          </dd>
        </div>

        <div className="sm:col-span-2">
          <dt className="text-xs text-text-muted">Phương thức hoàn tiền</dt>
          <dd className="mt-1 font-medium text-text">{refund.method}</dd>
        </div>

        {refund.completedAt && (
          <div className="sm:col-span-2">
            <dt className="text-xs text-text-muted">Thời gian hoàn tất</dt>
            <dd className="mt-1 tabular-nums font-medium text-success">
              {formatDateTime(refund.completedAt)}
            </dd>
          </div>
        )}

        {refund.reason && (
          <div className="sm:col-span-2 rounded-lg border border-border-subtle bg-bg px-3.5 py-2.5">
            <dt className="text-xs font-medium text-text-muted">
              Lý do hoàn tiền
            </dt>
            <dd className="mt-0.5 text-sm text-text-secondary">
              {refund.reason}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
