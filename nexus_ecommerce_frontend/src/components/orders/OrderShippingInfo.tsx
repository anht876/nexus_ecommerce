import { MapPin, Truck, Copy, Check, Phone, User } from "lucide-react";
import { useState } from "react";
import type { BuyerOrderDetail } from "../../types/orderType";
import { formatDateTime } from "../../utils/orderFormatters";

interface OrderShippingInfoProps {
  order: BuyerOrderDetail;
  trackingExpanded: boolean;
  onToggleTracking: () => void;
  onCopyTracking: (code: string) => void;
}

export function OrderShippingInfo({
  order,
  trackingExpanded,
  onToggleTracking,
  onCopyTracking,
}: OrderShippingInfoProps) {
  const [copied, setCopied] = useState(false);

  const fullAddress = [
    order.shippingAddress.addressLine,
    order.shippingAddress.ward,
    order.shippingAddress.district,
    order.shippingAddress.city,
  ]
    .filter(Boolean)
    .join(", ");

  const handleCopy = () => {
    if (!order.trackingCode) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(order.trackingCode).catch(() => {});
    }
    setCopied(true);
    onCopyTracking(order.trackingCode);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section
      aria-label="Thông tin giao hàng"
      className="rounded-lg border border-border bg-surface p-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-3.5">
        <h2 className="text-base font-semibold text-text">
          Thông tin giao hàng
        </h2>
        {order.status === "SHIPPING" && (
          <button
            type="button"
            onClick={onToggleTracking}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{trackingExpanded ? "Ẩn hành trình" : "Theo dõi đơn"}</span>
          </button>
        )}
      </div>

      {/* Recipient & Address */}
      <div className="mt-4 space-y-2.5 text-sm">
        <div className="flex items-start gap-2.5">
          <User
            className="mt-0.5 h-4 w-4 shrink-0 text-text-muted"
            aria-hidden="true"
          />
          <p className="font-semibold text-text">
            {order.shippingAddress.recipientName}
          </p>
        </div>

        <div className="flex items-start gap-2.5">
          <Phone
            className="mt-0.5 h-4 w-4 shrink-0 text-text-muted"
            aria-hidden="true"
          />
          <p className="tabular-nums text-text-secondary">
            {order.shippingAddress.phone}
          </p>
        </div>

        <div className="flex items-start gap-2.5">
          <MapPin
            className="mt-0.5 h-4 w-4 shrink-0 text-text-muted"
            aria-hidden="true"
          />
          <p className="leading-relaxed text-text-secondary">{fullAddress}</p>
        </div>
      </div>

      {/* Shipping Method, Tracking Code, Status */}
      <div className="mt-4 space-y-2.5 border-t border-border-subtle pt-4 text-sm">
        <div className="flex items-start justify-between gap-3">
          <span className="text-text-muted">Phương thức</span>
          <span className="text-right font-medium text-text">
            {order.shippingMethod || "Giao hàng tiêu chuẩn"}
          </span>
        </div>

        {order.trackingCode && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-text-muted">Mã vận đơn</span>
            <div className="flex items-center gap-1.5">
              <span className="tabular-nums font-semibold text-text">
                {order.trackingCode}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Sao chép mã vận đơn"
                className="rounded p-1 text-text-muted transition-colors hover:bg-surface-subtle hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        )}

        {order.shippingStatusLabel && (
          <div className="flex items-start justify-between gap-3">
            <span className="shrink-0 text-text-muted">Trạng thái</span>
            <span className="text-right font-medium text-text-secondary">
              {order.shippingStatusLabel}
            </span>
          </div>
        )}
      </div>

      {/* Expandable Shipping Tracking Timeline */}
      {order.shippingMilestones &&
        order.shippingMilestones.length > 0 &&
        trackingExpanded && (
          <div
            id="shipping-tracking-timeline"
            className="mt-5 border-t border-border-subtle pt-4"
          >
            <h3 className="mb-3.5 text-xs font-semibold tracking-wide text-text-secondary">
              Hành trình vận chuyển
            </h3>
            <ol className="space-y-4">
              {[...order.shippingMilestones]
                .reverse()
                .map((milestone, idx, arr) => {
                  const isLast = idx === arr.length - 1;
                  const isCurrent = milestone.state === "current";
                  return (
                    <li
                      key={milestone.id}
                      className="relative flex items-start gap-3"
                    >
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className="absolute left-[7px] top-4 h-[calc(100%+8px)] w-0.5 bg-border"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={`relative z-10 mt-1 h-4 w-4 shrink-0 rounded-full border-2 ${
                          isCurrent
                            ? "border-primary bg-primary ring-4 ring-primary/15"
                            : "border-primary bg-surface"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-sm font-semibold ${
                            isCurrent ? "text-primary" : "text-text"
                          }`}
                        >
                          {milestone.label}
                        </p>
                        {milestone.description && (
                          <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                            {milestone.description}
                          </p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-text-muted">
                          {milestone.timestamp && (
                            <span className="tabular-nums">
                              {formatDateTime(milestone.timestamp)}
                            </span>
                          )}
                          {milestone.timestamp && milestone.location && (
                            <span aria-hidden="true">·</span>
                          )}
                          {milestone.location && (
                            <span>{milestone.location}</span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
            </ol>
          </div>
        )}
    </section>
  );
}
