import { MessageSquareText, Star } from "lucide-react";
import type { BuyerOrderDetail } from "../../types/orderType";
import { formatDateTime } from "../../utils/orderFormatters";

interface OrderDetailNotesProps {
  order: BuyerOrderDetail;
}

export function OrderDetailNotes({ order }: OrderDetailNotesProps) {
  return (
    <>
      {order.hasRatedSeller && order.sellerRating && (
        <section
          aria-label="Đánh giá của bạn"
          className="rounded-lg border border-border bg-surface p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
            <h2 className="text-base font-semibold text-text">
              Đánh giá của bạn
            </h2>
            <span className="tabular-nums text-xs text-text-muted">
              Gửi lúc {formatDateTime(order.sellerRating.submittedAt)}
            </span>
          </div>
          <div
            className="mt-3.5 flex items-center gap-1"
            aria-label={`${order.sellerRating.rating} trên 5 sao`}
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                className={`h-4.5 w-4.5 ${
                  star <= order.sellerRating!.rating
                    ? "fill-amber-400 text-amber-400"
                    : "text-slate-200"
                }`}
                aria-hidden="true"
              />
            ))}
            <span className="ml-2 text-sm font-semibold text-text">
              {order.sellerRating.rating}/5 sao
            </span>
          </div>
          {order.sellerRating.comment && (
            <p className="mt-2.5 text-sm leading-relaxed text-text-secondary">
              “{order.sellerRating.comment}”
            </p>
          )}
        </section>
      )}

      {order.buyerNote && (
        <section
          aria-label="Ghi chú của người mua"
          className="rounded-lg border border-border bg-surface p-5"
        >
          <div className="flex items-center gap-2">
            <MessageSquareText
              className="h-4 w-4 text-text-muted"
              aria-hidden="true"
            />
            <h2 className="text-base font-semibold text-text">
              Ghi chú của người mua
            </h2>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-text-secondary">
            {order.buyerNote}
          </p>
        </section>
      )}
    </>
  );
}
