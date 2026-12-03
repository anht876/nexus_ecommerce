import { useEffect, useState } from "react";
import { Star, X, Loader2 } from "lucide-react";

interface RatingDialogProps {
  isOpen: boolean;
  orderCode: string;
  sellerName: string;
  productName: string;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (rating: number, comment: string) => void;
}

const RATING_LABELS: Record<number, string> = {
  1: "Rất không hài lòng",
  2: "Chưa hài lòng",
  3: "Bình thường",
  4: "Hài lòng",
  5: "Rất hài lòng",
};

export function RatingDialog({
  isOpen,
  orderCode,
  sellerName,
  productName,
  isSubmitting,
  onClose,
  onSubmit,
}: RatingDialogProps) {
  const [rating, setRating] = useState<number>(5);
  const [hoveredRating, setHoveredRating] = useState<number>(0);
  const [comment, setComment] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setRating(5);
    setHoveredRating(0);
    setComment("");
  }, [isOpen]);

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

  const activeRating = hoveredRating || rating;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || rating < 1) return;
    onSubmit(rating, comment);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rating-dialog-title"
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
              id="rating-dialog-title"
              className="text-base font-bold text-text"
            >
              Đánh giá người bán
            </h2>
            <p className="mt-0.5 text-xs text-text-muted">
              {sellerName} · <span className="tabular-nums">{orderCode}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Đóng hộp thoại đánh giá"
            className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface-subtle hover:text-text disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="px-5 py-5">
            <p className="line-clamp-2 rounded-lg border border-border-subtle bg-bg px-3.5 py-2.5 text-xs font-medium text-text-secondary">
              {productName}
            </p>

            {/* Star Selector */}
            <div className="mt-5 text-center">
              <p className="text-sm font-medium text-text">
                Chất lượng sản phẩm và dịch vụ của người bán
              </p>
              <div
                className="mt-3 flex items-center justify-center gap-2"
                role="radiogroup"
                aria-label="Chọn số sao đánh giá từ 1 đến 5"
              >
                {[1, 2, 3, 4, 5].map((star) => {
                  const filled = star <= activeRating;
                  return (
                    <button
                      key={star}
                      type="button"
                      role="radio"
                      aria-checked={rating === star}
                      aria-label={`${star} sao - ${RATING_LABELS[star]}`}
                      disabled={isSubmitting}
                      onMouseEnter={() => setHoveredRating(star)}
                      onMouseLeave={() => setHoveredRating(0)}
                      onClick={() => setRating(star)}
                      className="rounded-md p-1.5 transition-transform duration-150 hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <Star
                        className={`h-8 w-8 transition-colors ${
                          filled
                            ? "fill-amber-400 text-amber-400"
                            : "fill-transparent text-slate-300"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-sm font-semibold text-primary">
                {RATING_LABELS[activeRating]} ({activeRating}/5 sao)
              </p>
            </div>

            {/* Optional Comment */}
            <div className="mt-5">
              <label
                htmlFor="seller-rating-comment"
                className="mb-1.5 block text-xs font-semibold text-text"
              >
                Nhận xét của bạn (tùy chọn)
              </label>
              <textarea
                id="seller-rating-comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                disabled={isSubmitting}
                placeholder="Chia sẻ trải nghiệm về sản phẩm, đóng gói hoặc thời gian giao hàng..."
                className="w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-border-subtle bg-bg/50 px-5 py-3.5 rounded-b-lg">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              {isSubmitting && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>{isSubmitting ? "Đang gửi..." : "Gửi đánh giá"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
