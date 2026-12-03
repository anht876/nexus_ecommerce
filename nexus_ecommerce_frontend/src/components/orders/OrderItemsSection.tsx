import { Store, Gavel } from "lucide-react";
import type { BuyerOrderDetail } from "../../types/orderType";
import { formatVND } from "../../utils/orderFormatters";
import { OrderImage } from "./OrderImage";

interface OrderItemsSectionProps {
  order: BuyerOrderDetail;
}

export function OrderItemsSection({ order }: OrderItemsSectionProps) {
  return (
    <section
      aria-label="Sản phẩm trong đơn"
      className="rounded-lg border border-border bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-base font-semibold text-text">
            Sản phẩm trong đơn ({order.items.length})
          </h2>
          {order.isAuctionOrder && (
            <span className="inline-flex items-center gap-1 rounded-md border border-primary-border bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
              <Gavel className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Đơn từ phiên đấu giá</span>
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary">
          <Store className="h-4 w-4 text-text-muted" aria-hidden="true" />
          <span>{order.sellerName}</span>
        </span>
      </div>

      <ul className="divide-y divide-border-subtle">
        {order.items.map((item) => (
          <li
            key={item.id}
            className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-start"
          >
            <OrderImage
              src={item.imageUrl}
              alt={item.productName}
              className="h-20 w-20 sm:h-22 sm:w-22"
            />
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold leading-snug text-text sm:text-[15px]">
                {item.productName}
              </h3>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-text-muted">
                {item.variant && <span>Phân loại: {item.variant}</span>}
                {item.variant && item.sku && <span aria-hidden="true">·</span>}
                {item.sku && (
                  <span className="tabular-nums">SKU: {item.sku}</span>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
                <span>Người bán: {item.sellerName}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  Đơn giá: {formatVND(item.unitPrice)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-medium text-text">
                  Số lượng: x{item.quantity}
                </span>
              </div>
            </div>

            <div className="shrink-0 sm:text-right">
              <p className="text-xs text-text-muted">Thành tiền</p>
              <p className="mt-0.5 tabular-nums text-sm font-bold text-text sm:text-base">
                {formatVND(item.lineTotal)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
